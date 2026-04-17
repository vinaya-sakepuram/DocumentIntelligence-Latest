
from typing import List, Dict, Any, Optional
from datetime import datetime
from core.database import db

# Collection names
COL_UPLOADS = "uploads"
COL_DOCUMENTS = "documents"
COL_PATIENTS = "patients"
COL_CHUNKS = "chunks"
COL_CHAT_CACHE = "chat_cache"

# -------------------------------------------------------------------
# Database Initialization
# -------------------------------------------------------------------

async def ensure_indexes():
    """Create indexes for better query performance and duplicate detection."""
    try:
        # Index for fast duplicate document lookup by file hash
        await db.get_db()[COL_DOCUMENTS].create_index(
            [("file_hash", 1)],
            name="idx_file_hash"
        )
        
        # Index for healthcare documents with ICD codes
        await db.get_db()[COL_DOCUMENTS].create_index(
            [("file_hash", 1), ("is_healthcare", 1)],
            name="idx_file_hash_healthcare"
        )
        
        # Index for patient queries
        await db.get_db()[COL_DOCUMENTS].create_index(
            [("analysis.patient_info.patient_id", 1)],
            name="idx_patient_id"
        )
        
        # Index for cache lookup (fast cache key search)
        await db.get_db()[COL_CHAT_CACHE].create_index(
            [("cache_key", 1)],
            unique=True,
            name="idx_cache_key"
        )
        
        # Index for cache expiry cleanup
        await db.get_db()[COL_CHAT_CACHE].create_index(
            [("cached_at", 1)],
            name="idx_cached_at"
        )
        
        # Index for file-specific cache queries
        await db.get_db()[COL_CHAT_CACHE].create_index(
            [("file_id", 1)],
            name="idx_cache_file_id"
        )
        
        print("✓ Database indexes created successfully")
    except Exception as e:
        print(f"Warning: Could not create indexes: {e}")

# -------------------------------------------------------------------
# Database Helper Functions
# -------------------------------------------------------------------

async def create_upload_record(data: Dict[str, Any]):
    """Insert a new upload record."""
    await db.get_db()[COL_UPLOADS].insert_one(data)

async def update_upload_status(upload_id: str, status: str, documents: List[Dict[str, Any]] = None):
    """Update upload status and add documents list."""
    update_data = {"status": status}
    if documents:
        update_data["documents"] = documents
    
    await db.get_db()[COL_UPLOADS].update_one(
        {"upload_id": upload_id},
        {"$set": update_data}
    )

async def insert_document(data: Dict[str, Any]):
    """Insert a processed document record. Always creates new entries to maintain upload history."""
    await db.get_db()[COL_DOCUMENTS].insert_one(data)

async def get_document(document_id: str):
    """Get document by ID."""
    return await db.get_db()[COL_DOCUMENTS].find_one({"document_id": document_id})

async def insert_chunks(chunks: List[Dict[str, Any]]):
    """Insert vectorized chunks."""
    if chunks:
        await db.get_db()[COL_CHUNKS].insert_many(chunks)

async def upsert_patient(patient_id: str, patient_info: Dict[str, Any], doc_date: Optional[str]):
    """
    Update patient info. logic to check 'latest date' can be complex 
    if date formats vary, but we'll simplistic logic or just merge for now.
    """
    # Check if patient exists
    existing = await db.get_db()[COL_PATIENTS].find_one({"patient_id": patient_id})
    
    update_data = {
        "patient_id": patient_id,
        "patient_info": patient_info, # Overwriting with latest parsed info
        "last_updated": datetime.utcnow()
    }
    
    if doc_date:
        update_data["latest_date_in_doc"] = doc_date

    if existing:
        await db.get_db()[COL_PATIENTS].update_one(
            {"patient_id": patient_id},
            {"$set": update_data}
        )
    else:
        await db.get_db()[COL_PATIENTS].insert_one(update_data)

async def get_chunks_for_document(document_id: str):
    cursor = db.get_db()[COL_CHUNKS].find({"document_id": document_id})
    return await cursor.to_list(length=None)

async def delete_document_data(document_id: str):
    """Delete document and its chunks from DB."""
    await db.get_db()[COL_DOCUMENTS].delete_one({"document_id": document_id})
    await db.get_db()[COL_CHUNKS].delete_many({"document_id": document_id})

async def remove_document_from_upload(upload_id: str, document_id: str):
    """Remove document reference from an upload record."""
    await db.get_db()[COL_UPLOADS].update_one(
        {"upload_id": upload_id},
        {"$pull": {"documents": {"document_id": document_id}}}
    )

async def get_documents_by_patient_and_upload(patient_id: str, upload_id: str):
    """Get all documents for a specific patient within a specific upload."""
    cursor = db.get_db()[COL_DOCUMENTS].find({
        "upload_id": upload_id,
        "analysis.patient_info.patient_id": patient_id
    })
    return await cursor.to_list(length=None)

async def get_duplicate_documents(file_hash: str):
    """Find documents with the same file hash (duplicates)."""
    cursor = db.get_db()[COL_DOCUMENTS].find({"file_hash": file_hash})
    return await cursor.to_list(length=None)

async def search_chunks(query_vector: List[float], limit: int = 5):
    """
    Placeholder for vector search. 
    Real implementation depends on if using Atlas Vector Search or raw cosine similarity.
    For now, we just return nothing or basic find. 
    User didn't specify vector DB details other than 'chunks creates vectorized retrieval formatted data'.
    """
    # TODO: Implement vector search
    pass
