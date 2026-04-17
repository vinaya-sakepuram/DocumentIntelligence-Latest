
from typing import List, Optional, Dict, Any
from pydantic import BaseModel
from datetime import datetime

class AnalysisRequest(BaseModel):
    query: str
    file_id: Optional[str] = None

class UploadDocumentSummary(BaseModel):
    document_name: str
    document_id: Optional[str] = None
    status: str
    is_healthcare: Optional[bool] = None
    document_type: Optional[str] = None
    error: Optional[str] = None

class UploadResponse(BaseModel):
    upload_id: str
    message: str
    status: Optional[str] = None
    documents: Optional[List[UploadDocumentSummary]] = None
    failed_documents: Optional[List[UploadDocumentSummary]] = None

class DocumentSchema(BaseModel):
    document_id: str
    upload_id: str
    filename: str
    is_healthcare: bool
    document_type: str
    processed_at: datetime
    analysis: Dict[str, Any]
    searchable: bool = False
    chat_available: bool = False

class UploadSchema(BaseModel):
    upload_id: str
    upload_type: str
    documents: List[Dict[str, Any]]
    status: str
    created_at: datetime
