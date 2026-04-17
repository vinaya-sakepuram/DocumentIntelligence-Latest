from fastapi import FastAPI, UploadFile, File, HTTPException
from fastapi.responses import FileResponse, Response
import fitz
from azure.ai.documentintelligence import DocumentIntelligenceClient
from azure.core.credentials import AzureKeyCredential
from azure.ai.documentintelligence.models import DocumentContentFormat
from pathlib import Path
from dotenv import load_dotenv
import os
import uuid
import json
from utils import process_result  # returns pandas DataFrame

# -------------------------------------------------------------------
# Environment setup
# -------------------------------------------------------------------

env_path = Path(__file__).parent / ".env"
load_dotenv(dotenv_path=env_path)

ENDPOINT = os.getenv("ENDPOINT")
API_KEY = os.getenv("API_KEY")

if not ENDPOINT or not API_KEY:
    raise RuntimeError("ENDPOINT or API_KEY not set")

# -------------------------------------------------------------------
# App + storage
# -------------------------------------------------------------------

app = FastAPI()

@app.get("/")
def read_root():
    return {"message": "Searchable PDF Service is running", "service": "searchable"}

@app.get("/favicon.ico")
def favicon():
    return {"message": "No favicon available"}

OUTPUT_FOLDER = Path("output")
OUTPUT_FOLDER.mkdir(exist_ok=True)

# -------------------------------------------------------------------
# PDF processing
# -------------------------------------------------------------------

@app.post("/process-pdf/")
async def process_pdf(file: UploadFile = File(...)):
    try:
        print("--------------------------------------------------")
        print(f"Received file: {file.filename}")

        # sanitize filename
        import re
        safe_filename = re.sub(r'[^\w\-_\.]', '_', file.filename)
        
        uuid_str = str(uuid.uuid4())
        # New folder naming convention: filename___uuid
        folder_name = f"{safe_filename}___{uuid_str}"
        
        request_folder = OUTPUT_FOLDER / folder_name
        request_folder.mkdir(parents=True, exist_ok=True)

        output_pdf = request_folder / "output.pdf"
        output_json = request_folder / "results.json"

        print(f"Generated output folder: {folder_name}")

        print("Initializing Azure Document Intelligence client...")
        client = DocumentIntelligenceClient(
            endpoint=ENDPOINT,
            credential=AzureKeyCredential(API_KEY),
        )

        print("Reading uploaded PDF bytes...")
        file_bytes = await file.read()
        print(f"Read {len(file_bytes)} bytes")

        print("Starting OCR (prebuilt-layout)...")
        poller = client.begin_analyze_document(
            "prebuilt-layout",
            body=file_bytes,
            output_content_format=DocumentContentFormat.MARKDOWN,
        )

        print("Waiting for OCR result...")
        result = poller.result()
        print(f"OCR completed. Pages detected: {len(result.pages)}")

        print("Processing OCR result into structured DataFrame...")
        processed_df = await process_result(result)
        print(f"Processed rows: {len(processed_df)}")

        print("Saving processed results as JSON...")
        processed_df.to_json(
            output_json,
            orient="records",
            indent=2,
            force_ascii=False,
        )

        print("Opening original PDF...")
        original_doc = fitz.open(stream=file_bytes, filetype="pdf")

        print("Creating new searchable PDF...")
        new_doc = fitz.open()

        for page_idx, azure_page in enumerate(result.pages):
            if page_idx >= len(original_doc):
                break

            print(f"Processing page {page_idx + 1}/{len(result.pages)}")

            original_page = original_doc[page_idx]
            page_width = original_page.rect.width
            page_height = original_page.rect.height

            pix = original_page.get_pixmap(matrix=fitz.Matrix(2, 2))
            new_page = new_doc.new_page(width=page_width, height=page_height)
            new_page.insert_image(
                fitz.Rect(0, 0, page_width, page_height),
                pixmap=pix,
            )

            scale_x = page_width / azure_page.width
            scale_y = page_height / azure_page.height

            word_count = 0

            for word in azure_page.words:
                if not word.content or len(word.polygon) < 8:
                    continue

                xs = [word.polygon[i] * scale_x for i in range(0, 8, 2)]
                ys = [word.polygon[i] * scale_y for i in range(1, 8, 2)]
                rect = fitz.Rect(min(xs), min(ys), max(xs), max(ys))

                if rect.width < 1 or rect.height < 1:
                    continue

                min_fs, max_fs = 1.0, rect.height * 2
                best_fs = rect.height

                for _ in range(15):
                    fs = (min_fs + max_fs) / 2
                    text_width = fitz.get_text_length(
                        word.content, fontname="helv", fontsize=fs
                    )
                    if text_width <= rect.width * 0.98:
                        best_fs = fs
                        min_fs = fs
                    else:
                        max_fs = fs

                new_page.insert_text(
                    fitz.Point(rect.x0, rect.y1),
                    word.content,
                    fontsize=best_fs,
                    fontname="helv",
                    render_mode=3,
                    color=(0, 0, 0),
                )

                word_count += 1

            print(f"Page {page_idx + 1}: inserted {word_count} words")

        print("Closing original PDF...")
        original_doc.close()

        print("Saving searchable PDF...")
        new_doc.save(
            output_pdf,
            garbage=4,
            deflate=True,
            clean=True,
            pretty=True,
        )
        new_doc.close()

        print(f"Processing completed for: {folder_name}")
        print("--------------------------------------------------")

        return {
            "request_id": folder_name, # returning folder name as ID
            "pdf": "output.pdf",
            "json": "results.json",
        }

    except Exception as e:
        print("ERROR during PDF processing")
        print(str(e))
        raise HTTPException(status_code=500, detail=str(e))


# -------------------------------------------------------------------
# Retrieve PDF as BYTES
# -------------------------------------------------------------------

@app.get("/pdf-bytes/{folder_name}")
async def get_pdf_bytes(folder_name: str):
    file_path = OUTPUT_FOLDER / folder_name / "output.pdf"
    if not file_path.exists():
        raise HTTPException(status_code=404, detail="PDF not found")

    pdf_bytes = file_path.read_bytes()
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={
            "Content-Disposition": 'inline; filename="output.pdf"'
        },
    )


@app.get("/results-json/{folder_name}")
async def get_results_json(folder_name: str):
    file_path = OUTPUT_FOLDER / folder_name / "results.json"
    if not file_path.exists():
        raise HTTPException(status_code=404, detail="Results JSON not found")
        
    import json
    with open(file_path, "r", encoding="utf-8") as f:
        data = json.load(f)
        
    return data

@app.get("/json-file/{folder_name}")
async def get_json_file(folder_name: str):
    file_path = OUTPUT_FOLDER / folder_name / "results.json"
    if not file_path.exists():
        raise HTTPException(status_code=404, detail="Results JSON not found")

    file_bytes = file_path.read_bytes()
    return Response(
        content=file_bytes,
        media_type="application/json",
        headers={
            "Content-Disposition": 'attachment; filename="results.json"'
        },
    )

@app.get("/list-results/")
async def list_results():
    results = []
    if OUTPUT_FOLDER.exists():
        for item in OUTPUT_FOLDER.iterdir():
            if item.is_dir():
                # Parse filename and uuid if possible, else just use raw name
                folder_name = item.name
                
                pdf_exists = (item / "output.pdf").exists()
                json_exists = (item / "results.json").exists()
                
                results.append({
                    "name": folder_name,
                    "pdf_available": pdf_exists,
                    "results_available": json_exists,
                })
    return results

@app.delete("/delete-result/{folder_name}")
async def delete_result(folder_name: str):
    folder_path = OUTPUT_FOLDER / folder_name
    if not folder_path.exists():
         raise HTTPException(status_code=404, detail="Folder not found")
    
    import shutil
    try:
        shutil.rmtree(folder_path)
        return {"status": "deleted", "folder": folder_name}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


# -------------------------------------------------------------------
# Retrieve JSON results
# -------------------------------------------------------------------

@app.get("/results-json/{request_id}")
async def get_results_json(request_id: str):
    print(f"JSON request received for UUID: {request_id}")

    json_path = OUTPUT_FOLDER / request_id / "results.json"
    if not json_path.exists():
        raise HTTPException(status_code=404, detail="JSON not found")

    json_bytes = json_path.read_bytes()
    print(f"Returning {len(json_bytes)} bytes")

    return Response(
        content=json_bytes,
        media_type="application/json",
    )


# -------------------------------------------------------------------
# Optional: direct PDF download
# -------------------------------------------------------------------

@app.get("/download/{request_id}")
async def download_pdf(request_id: str):
    print(f"Download request received for UUID: {request_id}")

    file_path = OUTPUT_FOLDER / request_id / "output.pdf"
    if not file_path.exists():
        raise HTTPException(status_code=404, detail="PDF not found")

    return FileResponse(
        file_path,
        media_type="application/pdf",
        filename="output.pdf",
    )
