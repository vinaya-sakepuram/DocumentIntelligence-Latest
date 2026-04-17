
import difflib
import json
import os
import hashlib
import io

from openai import AzureOpenAI
from dotenv import load_dotenv

# Optional PDF tools (if needed for older logic, keeping them as they were in utils.py)
# from PyPDF2 import PdfReader
# import pytesseract
# from pdf2image import convert_from_path
# from PIL import Image
from azure.ai.formrecognizer import DocumentAnalysisClient
from azure.core.credentials import AzureKeyCredential

load_dotenv()

# Azure Form Recognizer credentials (hardcoded in original utils.py)
FR_ENDPOINT = "https://pii-redaction-di.cognitiveservices.azure.com/"
FR_KEY = "7NefYh72bf2AJ4izaTDjnVfBSHk4bzaC8U9H8IKOJj6XySIU8EiJJQQJ99BFACYeBjFXJ3w3AAALACOGmeN6"

# Azure OpenAI Setup
client = AzureOpenAI(
    api_key=os.getenv("AZURE_OPENAI_KEY"),
    api_version=os.getenv("AZURE_OPENAI_API_VERSION"),
    azure_endpoint=os.getenv("AZURE_OPENAI_ENDPOINT")
)
deployment_name = os.getenv("AZURE_OPENAI_DEPLOYMENT_NAME")

def safe_filename(name: str) -> str:
    return "".join(c if c.isalnum() or c in "._-" else "_" for c in name)


def analyze_pdf_document(document_stream):
    document_analysis_client = DocumentAnalysisClient(
        endpoint=FR_ENDPOINT, credential=AzureKeyCredential(FR_KEY)
    )
 
    poller = document_analysis_client.begin_analyze_document(
        "prebuilt-document", document_stream
    )
    result = poller.result()
 
    return result

def extract_text_from_pdf(pdf_file_path):
    """
    Extracts text using Azure Document Intelligence (Form Recognizer).
    """
    text = ""
    with open(pdf_file_path, "rb") as f:
        pdf_content = f.read()
        pdf_bytestream = io.BytesIO(pdf_content)
        result = analyze_pdf_document(pdf_bytestream)
        text = result.content
    return text

def call_openai(prompt, *, temperature: float = 0.0, seed: int | None = 42):
    try:
        kwargs = {
            "model": deployment_name,
            "messages": [
                {"role": "system", "content": "You are a helpful and precise medical document analysis assistant."},
                {"role": "user", "content": prompt},
            ],
            "temperature": temperature,
        }
        # Seeded responses are deterministic when supported; allow callers to disable.
        if seed is not None:
            kwargs["seed"] = seed

        response = client.chat.completions.create(
            **kwargs
        )
        result = response.choices[0].message.content
        
        # Log the response for debugging
        print(f"OpenAI Response (first 200 chars): {result[:200]}...")
        
        return result
    except Exception as e:
        error_msg = f"OpenAI Error: {str(e)}"
        print(f"OpenAI API Error: {error_msg}")
        return error_msg

def get_embeddings(text):
    """
    Generates embeddings for the given text using Azure OpenAI.
    """
    try:
        # Assuming a standard deployment name or getting from env if possible
        # defaulting to text-embedding-ada-002 if not set, or use the same deployment if multimodality supported?
        # Best practice: use separate deployment. logic: try env header, else default.
        emb_deployment = os.getenv("AZURE_OPENAI_EMBEDDING_DEPLOYMENT", "text-embedding-ada-002")
        response = client.embeddings.create(
            input=text,
            model=emb_deployment
        )
        return response.data[0].embedding
    except Exception as e:
        print(f"Embedding Error: {str(e)}")
        return []

def clean_json_string(raw_str):
    """
    Cleans a raw JSON string by removing markdown code block syntax like ```json ... ```.
    If a dictionary is passed, it is first converted to a JSON string.
    """
    if isinstance(raw_str, dict):
        raw_str = json.dumps(raw_str, indent=2)  # Convert dict to a pretty-printed string

    cleaned = raw_str.strip()

    # Remove leading ```json or ``` if present
    if cleaned.startswith("```json"):
        cleaned = cleaned[len("```json"):].strip()
    elif cleaned.startswith("```"):
        cleaned = cleaned[len("```"):].strip()

    # Remove trailing ```
    if cleaned.endswith("```"):
        cleaned = cleaned[:-len("```")].strip()

    return cleaned

def get_file_hash(file):
    """Generate SHA256 hash of uploaded file contents."""
    hasher = hashlib.sha256()
    for chunk in file.chunks():
        hasher.update(chunk)
    return hasher.hexdigest()

def merge_icd_summaries(primary, secondary):
    merged = {}

    # Get all unique section names
    all_sections = set(primary.keys()).union(set(secondary.keys()))

    for section in all_sections:
        merged[section] = []
        seen_terms = set()

        # Add from primary
        for item in primary.get(section, []):
            term = item.get("term")
            if term and term not in seen_terms:
                merged[section].append(item)
                seen_terms.add(term)

        # Add from secondary (if not duplicate)
        for item in secondary.get(section, []):
            term = item.get("term")
            if term and term not in seen_terms:
                merged[section].append(item)
                seen_terms.add(term)

    return merged
