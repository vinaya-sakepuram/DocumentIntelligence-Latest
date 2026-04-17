
from fastapi import APIRouter, Body, HTTPException, Query
from typing import Optional
from datetime import datetime, timedelta
import hashlib
from utils.common import call_openai, clean_json_string
from prompts.templates import generate_insight_prompt, generate_reflective_analysis_prompt
from models.db import db, COL_DOCUMENTS, COL_CHUNKS
from utils.vector_store import vector_store

router = APIRouter()

# Cache collection name
COL_CHAT_CACHE = "chat_cache"

@router.post("/chat")
async def chat_response(
    query: str = Body(..., embed=True),
    file_id: Optional[str] = Body(None, embed=True)
):
    """
    Chat with a specific file (file_id) or potentially across files if logic extended.
    Currently defaults to single file context if file_id provided.
    Includes MongoDB caching for faster responses and cost savings.
    """
    if not query:
        raise HTTPException(status_code=400, detail="No query provided")

    # Generate cache key
    cache_key_data = f"{file_id or 'global'}:{query.strip().lower()}"
    cache_key = hashlib.md5(cache_key_data.encode()).hexdigest()
    
    # Check cache first
    try:
        cached_result = await db.get_db()[COL_CHAT_CACHE].find_one({"cache_key": cache_key})
        if cached_result:
            # Check if cache is still valid (24 hours)
            cached_at = cached_result.get("cached_at")
            if cached_at and (datetime.utcnow() - cached_at) < timedelta(hours=24):
                print(f"Cache HIT for query: {query[:50]}...")
                return {
                    "answer": cached_result.get("answer"),
                    "from_cache": True,
                    "cached_at": cached_at.isoformat()
                }
            else:
                # Cache expired, delete it
                await db.get_db()[COL_CHAT_CACHE].delete_one({"cache_key": cache_key})
                print(f"Cache EXPIRED for query: {query[:50]}...")
    except Exception as e:
        print(f"Cache check failed: {e}")
        # Continue without cache if there's an error

    print(f"Cache MISS for query: {query[:50]}...")
    context_text = ""
    
    try:
        if file_id:
            # Limit to specific document
            results = vector_store.search(query, k=10, document_id=file_id)
        else:
            # Search global context
            results = vector_store.search(query, k=10)
    except Exception as e:
        print(f"Vector search failed: {e}")
        results = []

        
    if not results and file_id:
         # Fallback to document analysis if no chunks or vector search failed
         doc = await db.get_db()[COL_DOCUMENTS].find_one({"document_id": file_id})
         if doc and doc.get("analysis"):
             context_text = str(doc["analysis"])
    elif not results:
        # If no vector search results and no file_id, try to get recent document content
        docs = await db.get_db()[COL_DOCUMENTS].find().sort("processed_at", -1).limit(3).to_list(length=3)
        if docs:
            context_text = "\n\n".join([str(d.get("analysis", "")) for d in docs])
    else:
        context_text = "\n\n".join([r["metadata"].get("markdown_content", "") for r in results])

    prompt = f"""
You are a precise and deterministic assistant.

### Instructions
- Answer **only** using the information present in the data below.
- Do **not** add assumptions, examples, or external knowledge.
- Do **not** mention the data, context, or phrases like "provided data".
- If the answer cannot be derived from the data, respond with:
  **"Insufficient information to answer the question."**
- The response **must** be written in **clean, well-formatted Markdown**.
- Use proper Markdown structure:
  - Headings (`##`, `###`) only when helpful
  - Bullet points or numbered lists where appropriate
  - Paragraphs for explanatory text
- Keep the answer concise, relevant, and aligned strictly to the question.

---

### Reference Content
{context_text[:10000]}

---

### Question
{query}

---

### Answer (Markdown only)
"""

    answer = call_openai(prompt)
    
    # Store in cache
    try:
        cache_document = {
            "cache_key": cache_key,
            "query": query.strip(),
            "file_id": file_id,
            "answer": answer.strip(),
            "cached_at": datetime.utcnow(),
            "context_length": len(context_text)
        }
        await db.get_db()[COL_CHAT_CACHE].insert_one(cache_document)
        print(f"Cached answer for query: {query[:50]}...")
    except Exception as e:
        print(f"Failed to cache answer: {e}")
        # Continue even if caching fails
    
    return {
        "answer": answer.strip(),
        "from_cache": False
    }


@router.get("/insight")
async def generate_insight(file_id: Optional[str] = None):
    """
    Generate insight for a specific file or a set of data.
    """
    context = []
    
    if file_id:
        doc = await db.get_db()[COL_DOCUMENTS].find_one({"document_id": file_id})
        if not doc:
             raise HTTPException(status_code=404, detail="Document not found")
        
        # Return existing insight if available
        if doc.get("analysis", {}).get("insight"):
            return {"insight": doc.get("analysis", {}).get("insight")}

        context = [doc.get("analysis", {})]
    else:
        # If no file_id, maybe fetch recent documents? 
        # Requirement says "insight", usually implies bulk or specific. 
        # Let's fetch last 5 documents analysis
        docs = await db.get_db()[COL_DOCUMENTS].find().sort("processed_at", -1).limit(5).to_list(length=5)
        context = [d.get("analysis", {}) for d in docs]
    
    prompt = generate_insight_prompt(context)
    response = clean_json_string(call_openai(prompt))

    if file_id:
        await db.get_db()[COL_DOCUMENTS].update_one(
            {"document_id": file_id},
            {"$set": {"analysis.insight": response}}
        )

    return {"insight": response}


@router.get("/reflect")
async def reflect_analysis(file_id: Optional[str] = None):
    # Similar logic to insight
    data_json = {}
    if file_id:
         doc = await db.get_db()[COL_DOCUMENTS].find_one({"document_id": file_id})
         if doc:
             data_json = doc.get("analysis", {})
    else:
         docs = await db.get_db()[COL_DOCUMENTS].find().sort("processed_at", -1).limit(5).to_list(length=5)
         data_json = [d.get("analysis", {}) for d in docs]

    prompt = generate_reflective_analysis_prompt(str(data_json))
    response = clean_json_string(call_openai(prompt))
    return {"reflection": response}


@router.get("/search/results")
async def list_search_results():
    """
    List processed documents from DB.
    """
    docs = await db.get_db()[COL_DOCUMENTS].find({}, {
        "document_id": 1, "filename": 1, "searchable": 1, "chat_available": 1
    }).sort("processed_at", -1).to_list(length=100)
    
    results = []
    for d in docs:
        results.append({
            "name": d["document_id"], # Maintaining similar API contract to old folder_name
            "original_name": d.get("filename"),
            "pdf_available": True, # Assumed if in DB
            "results_available": d.get("searchable", False)
        })
        
    return {"results": results}

@router.get("/get-analysis")
async def get_analysis(file_id: str):
    doc = await db.get_db()[COL_DOCUMENTS].find_one({"document_id": file_id})
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")
    return doc.get("analysis", {})

@router.get("/chunks/{file_id}")
async def get_document_chunks(file_id: str):
    """
    Fetch all chunks for a document including coordinates for highlighting.
    Reads directly from searchable PDF results.json if available.
    """
    import os
    import json
    from core.config import settings
    
    # First, try to read from searchable PDF results.json
    results_path = os.path.join(settings.MEDIA_ROOT, file_id, "results.json")
    
    if os.path.exists(results_path):
        try:
            with open(results_path, 'r', encoding='utf-8') as f:
                chunks_data = json.load(f)
            return chunks_data
        except Exception as e:
            print(f"Error reading results.json: {e}")
    
    # Fallback to MongoDB chunks collection
    chunks = await db.get_db()[COL_CHUNKS].find({"document_id": file_id}).sort("chunk_index", 1).to_list(length=None)
    if not chunks:
        # Check if document exists first
        doc = await db.get_db()[COL_DOCUMENTS].find_one({"document_id": file_id})
        if not doc:
            raise HTTPException(status_code=404, detail="Document not found")
        return []
    
    # Format for frontend
    results = []
    for c in chunks:
        results.append({
            "ChunkID": c.get("chunk_index"),
            "Page Number": c.get("page_number"),
            "MarkdownContent": c.get("markdown_content"),
            "ParagraphContent": c.get("paragraph_content"),
            "LineID": c.get("line_id", []),
            "ParagraphIDCoordinates": c.get("line_coordinates", []), # Map to what frontend expects
            "FullPath": c.get("document_type") # Using type as path for now
        })
    return results

@router.get("/analysis/combined/{patient_id}")
async def get_combined_chart_data(patient_id: str, upload_id: str = Query(None)):
    """
    Generate combined chart data for a patient across multiple documents.
    Filters by upload_id if provided to scope to specific upload batch.
    """
    from models.db import get_documents_by_patient_and_upload, COL_DOCUMENTS
    
    # If upload_id is provided, use it for filtering
    if upload_id:
        docs = await get_documents_by_patient_and_upload(patient_id, upload_id)
    else:
        # Get all documents for this patient
        docs = await db.get_db()[COL_DOCUMENTS].find({
            "analysis.patient_info.patient_id": patient_id
        }).to_list(length=None)
    
    if not docs:
        raise HTTPException(status_code=404, detail="No documents found for this patient")
    
    if len(docs) < 2:
        raise HTTPException(status_code=400, detail="Combined chart requires at least 2 documents")
    
    # Merge data from all documents
    combined_data = {
        "patient_id": patient_id,
        "upload_id": upload_id,
        "document_count": len(docs),
        "documents": [],
        "patient_info": None,
        "combined_section_summaries": {},
        "combined_icd_items": {},
        "is_healthcare": True,
        "document_type": "Combined Chart"
    }
    
    # Process each document
    for doc in docs:
        analysis = doc.get("analysis", {})
        
        # Get document type from analysis (same source as ICD items for consistency)
        doc_type = analysis.get("document_type") or doc.get("document_type", "Document")
        
        # Store document metadata with upload_id
        combined_data["documents"].append({
            "document_id": doc.get("document_id"),
            "filename": doc.get("filename"),
            "document_type": doc_type,
            "upload_id": doc.get("upload_id")
        })
        
        # Use first non-empty patient_info
        if not combined_data["patient_info"] and analysis.get("patient_info"):
            combined_data["patient_info"] = analysis.get("patient_info")
        
        # Merge section summaries with document type prefix (from analysis, same as ICD)
        # Include ALL sections from individual document (same as individual chart behavior)
        section_summaries = analysis.get("section_summaries", {})
        for section, summary in section_summaries.items():
            # Include all sections, even if empty (matching individual chart behavior)
            key = f"{doc_type} - {section}"
            # Don't overwrite if key already exists (preserve first occurrence)
            if key not in combined_data["combined_section_summaries"]:
                combined_data["combined_section_summaries"][key] = summary if summary else ""
        
        # Merge ICD items grouped by document type (from analysis)
        icd_items = analysis.get("icd_items", {})
        if icd_items:
            # Don't overwrite if document type already exists (preserve first occurrence)
            if doc_type not in combined_data["combined_icd_items"]:
                combined_data["combined_icd_items"][doc_type] = icd_items
    
    return combined_data


# ============================================
# Cache Management Endpoints
# ============================================

@router.get("/cache/stats")
async def get_cache_stats():
    """
    Get cache statistics: total entries, hit rate, storage size
    """
    try:
        total_entries = await db.get_db()[COL_CHAT_CACHE].count_documents({})
        
        # Get cache size estimate
        sample_docs = await db.get_db()[COL_CHAT_CACHE].find().limit(10).to_list(length=10)
        avg_size = sum(len(str(doc)) for doc in sample_docs) / max(len(sample_docs), 1)
        estimated_size_kb = (total_entries * avg_size) / 1024
        
        # Get oldest and newest cache entries
        oldest = await db.get_db()[COL_CHAT_CACHE].find_one(sort=[("cached_at", 1)])
        newest = await db.get_db()[COL_CHAT_CACHE].find_one(sort=[("cached_at", -1)])
        
        return {
            "total_cached_queries": total_entries,
            "estimated_size_kb": round(estimated_size_kb, 2),
            "oldest_cache": oldest.get("cached_at").isoformat() if oldest else None,
            "newest_cache": newest.get("cached_at").isoformat() if newest else None,
            "cache_ttl_hours": 24
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to get cache stats: {str(e)}")

@router.delete("/cache/clear")
async def clear_cache(file_id: Optional[str] = Query(None)):
    """
    Clear cache entries. If file_id provided, clears only that file's cache.
    Otherwise clears all cache.
    """
    try:
        if file_id:
            result = await db.get_db()[COL_CHAT_CACHE].delete_many({"file_id": file_id})
            return {
                "message": f"Cache cleared for file_id: {file_id}",
                "deleted_count": result.deleted_count
            }
        else:
            result = await db.get_db()[COL_CHAT_CACHE].delete_many({})
            return {
                "message": "All cache cleared",
                "deleted_count": result.deleted_count
            }
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to clear cache: {str(e)}")

@router.delete("/cache/expired")
async def clear_expired_cache():
    """
    Remove expired cache entries (older than 24 hours)
    """
    try:
        expiry_time = datetime.utcnow() - timedelta(hours=24)
        result = await db.get_db()[COL_CHAT_CACHE].delete_many({
            "cached_at": {"$lt": expiry_time}
        })
        return {
            "message": "Expired cache entries removed",
            "deleted_count": result.deleted_count
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to clear expired cache: {str(e)}")

@router.get("/cache/list")
async def list_cached_queries(limit: int = Query(20, le=100)):
    """
    List recent cached queries for debugging
    """
    try:
        cached_queries = await db.get_db()[COL_CHAT_CACHE].find(
            {},
            {"query": 1, "file_id": 1, "cached_at": 1, "context_length": 1}
        ).sort("cached_at", -1).limit(limit).to_list(length=limit)
        
        return {
            "total_shown": len(cached_queries),
            "queries": [
                {
                    "query": q.get("query"),
                    "file_id": q.get("file_id"),
                    "cached_at": q.get("cached_at").isoformat() if q.get("cached_at") else None,
                    "context_length": q.get("context_length")
                }
                for q in cached_queries
            ]
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to list cache: {str(e)}")
