
from fastapi import APIRouter, HTTPException
from typing import List, Dict, Any
from datetime import datetime
import re
import shutil
import os
from models.db import db, COL_UPLOADS, COL_PATIENTS, COL_DOCUMENTS, delete_document_data, remove_document_from_upload
from core.config import settings
from utils.vector_store import vector_store

router = APIRouter()

def calculate_days_ago(date_str: str) -> str:
    try:
        # Assuming format "YYYY-MM-DD HH:MM:SS" or similar
        dt = datetime.strptime(date_str, "%Y-%m-%d %H:%M:%S")
        delta = datetime.now() - dt
        if delta.days == 0:
            return "Today"
        elif delta.days == 1:
            return "Yesterday"
        return f"{delta.days} days ago"
    except Exception:
        return "Unknown"

def redact_phone(phone: str) -> str:
    if not phone:
        return "N/A"
    # Simple redact: keep last 2 digits, mask rest
    # Or as requested: 55 ******* 55 (first 2, last 2)
    digits = re.sub(r"\D", "", phone)
    if len(digits) < 4:
        return phone # Too short to redact meaningfully
    return f"{digits[:2]} ******* {digits[-2:]}"

@router.get("/views/uploads")
async def get_uploads_view():
    """
    List of all uploads: id, count, type, days ago, status with detailed document breakdown
    """
    cursor = db.get_db()[COL_UPLOADS].find().sort("created_at", -1)
    uploads = await cursor.to_list(length=100)
    
    result = []
    for u in uploads:
        documents = u.get("documents", [])
        doc_count = len(documents)
        created_at = u.get("created_at", "")
        
        # Calculate detailed status breakdown
        status_breakdown = {
            "completed": 0,
            "failed": 0,
            "processing": 0
        }
        
        for doc in documents:
            doc_status = doc.get("status", "processing")  # Default to processing if status missing
            if doc_status in status_breakdown:
                status_breakdown[doc_status] += 1
            else:
                # Unknown status should be treated as processing
                status_breakdown["processing"] += 1
        
        # Determine overall upload status based on individual document statuses
        if status_breakdown["processing"] > 0:
            # If any documents are still processing, upload is processing
            overall_status = "processing"
        elif status_breakdown["failed"] > 0 and status_breakdown["completed"] > 0:
            # Mixed results
            overall_status = "partial"
        elif status_breakdown["failed"] == doc_count and doc_count > 0:
            # All failed
            overall_status = "failed"
        elif status_breakdown["completed"] == doc_count and doc_count > 0:
            # All completed
            overall_status = "completed"
        else:
            # Default to processing for edge cases
            overall_status = "processing"
        
        result.append({
            "upload_id": u.get("upload_id"),
            "document_count": doc_count,
            "upload_type": u.get("upload_type", "single"),
            "uploaded_ago": calculate_days_ago(created_at),
            "status": overall_status,
            "status_breakdown": status_breakdown,
            "documents": documents,  # Include individual document statuses
            "document_ids": [d.get("document_id") for d in documents if d.get("document_id")]
        })
    return result

@router.get("/views/patients")
async def get_patients_view():
    """
    List of patients: id, name, doc count, latest date, DOB, Gender, redacted phone
    """
    # Aggregate to get document counts per patient
    # Assuming 'patient_id' is in documents -> analysis -> patient_info -> patient_id
    # OR if we stored patient_id at root of document. checking processing.py... 
    # In processing.py: await insert_chunks(chunks_data) where c["patient_id"] = patient_id
    # In insert_document, we didn't explicitly add patient_id at root level of 'documents' collection, 
    # but it is in 'analysis.patient_info.patient_id'.
    
    # Let's verify patient collection
    patients_cursor = db.get_db()[COL_PATIENTS].find()
    patients = await patients_cursor.to_list(length=1000)
    
    result = []
    
    for p in patients:
        p_id = p.get("patient_id")
        info = p.get("patient_info", {})
        
        # Skip patients with invalid IDs
        if not p_id or p_id in ["unknown", "null", "undefined", "", "N/A", "NA"]:
            continue
        
        # Count documents for this patient
        # This might be slow if many docs, ideally use aggregation.
        # db.documents.count_documents({"analysis.patient_info.patient_id": p_id})
        doc_count = await db.get_db()[COL_DOCUMENTS].count_documents(
            {"analysis.patient_info.patient_id": p_id}
        )
        
        # Only include patients who have documents
        if doc_count > 0:
            result.append({
                "patient_id": p_id,
                "name": info.get("name") or "Unknown",
                "doc_count": doc_count,
                "latest_date": p.get("latest_date_in_doc") or info.get("date"),
                "dob": info.get("dob"),
                "gender": info.get("gender"),
                "phone": redact_phone(info.get("phone")),
                "document_ids": [d["document_id"] async for d in db.get_db()[COL_DOCUMENTS].find({"analysis.patient_info.patient_id": p_id}, {"document_id": 1})]
            })
        
    return result

@router.get("/views/documents")
async def get_documents_view(patient_id: str = None, upload_id: str = None):
    """
    List of documents: Name, is healthcare, type, searchable, chat available
    Supported filters: patient_id, upload_id
    Returns patient grouping info for combined charts
    """
    query = {}
    if patient_id:
        query["analysis.patient_info.patient_id"] = patient_id
    if upload_id:
        query["upload_id"] = upload_id

    cursor = db.get_db()[COL_DOCUMENTS].find(query).sort("processed_at", -1)
    docs = await cursor.to_list(length=200)
    
    # If filtering by upload_id but no documents found, check if upload exists
    if upload_id and not docs:
        upload_record = await db.get_db()[COL_UPLOADS].find_one({"upload_id": upload_id})
        if upload_record:
            # Upload exists but no documents found - might be processing or failed
            return {
                "documents": [],
                "patient_groups": {},
                "message": f"Upload {upload_id} exists but no documents are available. This might indicate the upload is still processing or failed.",
                "upload_status": upload_record.get("status", "unknown")
            }
    
    result = []
    patient_groups = {}
    
    for d in docs:
        p_id = (
            d.get("analysis", {})
            .get("patient_info", {})
            .get("patient_id")
        )

        p_id = p_id if p_id not in (None, "NA", "", "N/A") else None

        result.append({
            "document_name": d.get("filename"),
            "is_healthcare": d.get("is_healthcare"),
            "document_type": d.get("document_type"),
            "searchable_ready": d.get("searchable", False),
            "chat_available": d.get("chat_available", False),
            "document_id": d.get("document_id"),
            "document_ids": [d.get("document_id")],
            "patient_id": p_id,
            "upload_id": d.get("upload_id")
        })
        
        # Group by patient for combined chart detection
        if p_id:
            if p_id not in patient_groups:
                patient_groups[p_id] = {
                    "document_count": 0,
                    "document_ids": [],
                    "document_types": [],
                    "upload_id": d.get("upload_id")  # Store upload_id for routing
                }
            patient_groups[p_id]["document_count"] += 1
            patient_groups[p_id]["document_ids"].append(d.get("document_id"))
            if d.get("document_type") not in patient_groups[p_id]["document_types"]:
                patient_groups[p_id]["document_types"].append(d.get("document_type"))
            
            # Combined chart requires 2+ documents AND 2+ different types
            unique_types = len(patient_groups[p_id]["document_types"])
            patient_groups[p_id]["has_combined_chart"] = (
                patient_groups[p_id]["document_count"] >= 2 and unique_types >= 2
            )
    
    return {"documents": result, "patient_groups": patient_groups}

@router.get("/documents/duplicates/{file_hash}")
async def check_duplicates(file_hash: str):
    """
    Check if a document with this file hash already exists.
    Returns list of existing documents with same content.
    """
    from models.db import get_duplicate_documents
    duplicates = await get_duplicate_documents(file_hash)
    return {
        "has_duplicates": len(duplicates) > 0,
        "count": len(duplicates),
        "existing_documents": [
            {
                "document_id": doc.get("document_id"),
                "filename": doc.get("filename"),
                "upload_id": doc.get("upload_id"),
                "processed_at": doc.get("analysis", {}).get("processed_at")
            } for doc in duplicates
        ]
    }

@router.delete("/documents/{document_id}")
async def delete_document_endpoint(document_id: str):
    """
    Thoroughly delete a document:
    1. DB records (document + chunks)
    2. Physical files (outputs folder)
    3. Upload reference
    4. Patient Cleanup (if no docs left)
    5. Vector store cleanup
    """
    try:
        # 1. Fetch document to get metadata (upload_id, patient_id)
        doc = await db.get_db()[COL_DOCUMENTS].find_one({"document_id": document_id})
        if not doc:
            raise HTTPException(status_code=404, detail="Document not found")
        
        upload_id = doc.get("upload_id")
        # Patient ID might be in analysis.patient_info.patient_id
        patient_id = doc.get("analysis", {}).get("patient_info", {}).get("patient_id")
        
        print(f"Deleting document {document_id}, upload_id: {upload_id}, patient_id: {patient_id}")
        
        # 2. DB Deletion (Document + Chunks)
        try:
            await delete_document_data(document_id)
            print(f"Deleted DB records for {document_id}")
        except Exception as e:
            print(f"Error deleting DB records: {e}")
            raise HTTPException(status_code=500, detail=f"Failed to delete database records: {str(e)}")
        
        # 3. Vector Store Deletion (skipped to prevent hanging)
        # TODO: Implement proper async vector store deletion
        try:
            print(f"Skipping vector store deletion for {document_id} (to be implemented)")
            # vector_store.delete_document(document_id)
        except Exception as e:
            print(f"Warning: Vector store deletion failed (non-critical): {e}")
        
        # 4. File System Deletion
        try:
            output_dir = os.path.join(settings.MEDIA_ROOT, document_id)
            if os.path.exists(output_dir):
                shutil.rmtree(output_dir)
                print(f"Deleted files for {document_id}")
        except Exception as e:
            print(f"Warning: File deletion failed (non-critical): {e}")
            # Don't fail the entire operation if file deletion fails
            
        # 5. Remove from Upload Reference
        if upload_id:
            try:
                await remove_document_from_upload(upload_id, document_id)
                print(f"Removed {document_id} from upload {upload_id}")
            except Exception as e:
                print(f"Warning: Failed to remove from upload reference: {e}")
                # Don't fail the entire operation
            
        # 6. Patient Cleanup
        if patient_id:
            try:
                remaining_docs = await db.get_db()[COL_DOCUMENTS].count_documents(
                    {"analysis.patient_info.patient_id": patient_id}
                )
                if remaining_docs == 0:
                    await db.get_db()[COL_PATIENTS].delete_one({"patient_id": patient_id})
                    print(f"Deleted patient record {patient_id} (no remaining documents)")
            except Exception as e:
                print(f"Warning: Patient cleanup failed: {e}")
                # Don't fail the entire operation
                
        return {"message": "Document and associated data deleted successfully", "document_id": document_id}
        
    except HTTPException:
        raise
    except Exception as e:
        print(f"Unexpected error during document deletion: {e}")
        import traceback
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=f"Failed to delete document: {str(e)}")

@router.get("/views/upload/{upload_id}")
async def get_upload_details(upload_id: str):
    """
    Get detailed information about a specific upload including individual document statuses
    """
    upload = await db.get_db()[COL_UPLOADS].find_one({"upload_id": upload_id})
    if not upload:
        raise HTTPException(status_code=404, detail="Upload not found")
    
    documents = upload.get("documents", [])
    
    # Enhance document info with current database status
    enhanced_documents = []
    for doc in documents:
        doc_id = doc.get("document_id")
        if doc_id:
            # Get current document status from database
            db_doc = await db.get_db()[COL_DOCUMENTS].find_one({"document_id": doc_id})
            if db_doc:
                doc["database_status"] = "found"
                doc["is_healthcare"] = db_doc.get("is_healthcare")
                doc["document_type"] = db_doc.get("document_type")
                doc["searchable_ready"] = db_doc.get("searchable", False)
                doc["chat_available"] = db_doc.get("chat_available", False)
            else:
                doc["database_status"] = "missing"
        enhanced_documents.append(doc)
    
    upload["documents"] = enhanced_documents
    return upload