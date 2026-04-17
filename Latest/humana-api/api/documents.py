
from typing import List
from fastapi import APIRouter, UploadFile, File, Form, HTTPException, Query
from fastapi.responses import FileResponse
import os
from core.config import settings
from services.processing import process_upload_batch
from models.schemas import UploadResponse

router = APIRouter()

@router.post("/process/unified_multi", response_model=UploadResponse)
async def process_multiple_files(
    files: List[UploadFile] = File(...),
    upload_type: str = Form("multi")
):
    try:
        result = await process_upload_batch(files, upload_type)
        return result
    except Exception as e:
        import traceback
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=str(e))

@router.get("/documents/{document_id}/download")
async def download_document_file(document_id: str, type: str = Query(..., pattern="^(pdf|json)$")):
    """
    Download the result PDF or JSON for a given document.
    """
    doc_dir = os.path.join(settings.MEDIA_ROOT, document_id)
    
    if type == "pdf":
        file_path = os.path.join(doc_dir, "output.pdf")
        filename = "output.pdf"
        media_type = "application/pdf"
        
        # Fallback to uploaded.pdf if output.pdf doesn't exist
        if not os.path.exists(file_path):
             file_path = os.path.join(doc_dir, "uploaded.pdf")
             filename = "uploaded.pdf"

    elif type == "json":
        file_path = os.path.join(doc_dir, "results.json")
        filename = "results.json"
        media_type = "application/json"
    
    if not os.path.exists(file_path):
        raise HTTPException(status_code=404, detail=f"{filename} not found for this document")

    return FileResponse(
        path=file_path, 
        filename=filename, 
        media_type=media_type, 
        headers={"Content-Disposition": f"attachment; filename={filename}"}
    )
