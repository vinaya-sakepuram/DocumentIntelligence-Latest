
import requests
import logging
import os

# -------------------------------------------------------------------
# Logger
# -------------------------------------------------------------------

logger = logging.getLogger(__name__)

# -------------------------------------------------------------------
# Service configuration
# -------------------------------------------------------------------

SEARCHABLE_SERVICE_URL = os.getenv(
    "SEARCHABLE_SERVICE_URL",
    "http://localhost:8010"
)

# -------------------------------------------------------------------
# Process PDF
# -------------------------------------------------------------------

def process_pdf_util(file_content: bytes, filename: str) -> str | None:
    """
    Calls the /process-pdf/ endpoint to process a PDF.
    Returns: folder_name (str) if successful
    """
    url = f"{SEARCHABLE_SERVICE_URL}/process-pdf/"
    files = {
        "file": (filename, file_content, "application/pdf")
    }

    try:
        response = requests.post(url, files=files)
        response.raise_for_status()

        data = response.json()
        folder_name = data.get("request_id") # Service returns folder_name as request_id

        if not folder_name:
            logger.error("process-pdf response missing request_id")
            return None

        return folder_name

    except requests.exceptions.RequestException as e:
        logger.error(f"Error calling process-pdf for {filename}: {e}")
        return None


# -------------------------------------------------------------------
# Get processed PDF bytes
# -------------------------------------------------------------------

def get_pdf_bytes_util(folder_name: str) -> bytes | None:
    """
    Calls /pdf-bytes/{folder_name} to retrieve the processed PDF.
    """
    url = f"{SEARCHABLE_SERVICE_URL}/pdf-bytes/{folder_name}"

    try:
        response = requests.get(url)
        response.raise_for_status()
        return response.content

    except requests.exceptions.RequestException as e:
        logger.error(f"Error retrieving PDF for {folder_name}: {e}")
        return None


# -------------------------------------------------------------------
# Get processed JSON results
# -------------------------------------------------------------------

def get_results_json_util(folder_name: str) -> dict | list | None:
    """
    Calls /results-json/{folder_name} to retrieve processed OCR results.
    """
    url = f"{SEARCHABLE_SERVICE_URL}/results-json/{folder_name}"

    try:
        response = requests.get(url)
        response.raise_for_status()
        return response.json()

    except requests.exceptions.RequestException as e:
        logger.error(f"Error retrieving JSON for {folder_name}: {e}")
        return None


# -------------------------------------------------------------------
# List All Results
# -------------------------------------------------------------------

def get_all_results_util() -> list:
    """
    Calls /list-results/ to retrieve all processed folders.
    """
    url = f"{SEARCHABLE_SERVICE_URL}/list-results/"
    try:
        response = requests.get(url)
        response.raise_for_status()
        return response.json()
    except requests.exceptions.RequestException as e:
        logger.error(f"Error listing results: {e}")
        return []

# -------------------------------------------------------------------
# Delete Result
# -------------------------------------------------------------------

def delete_result_util(folder_name: str) -> bool:
    """
    Calls /delete-result/{folder_name}.
    """
    url = f"{SEARCHABLE_SERVICE_URL}/delete-result/{folder_name}"
    try:
        response = requests.delete(url)
        response.raise_for_status()
        return True
    except requests.exceptions.RequestException as e:
        logger.error(f"Error deleting result {folder_name}: {e}")
        return False
