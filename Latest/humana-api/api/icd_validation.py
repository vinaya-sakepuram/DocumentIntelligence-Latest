from fastapi import APIRouter, HTTPException, Body
from typing import Dict, Any
from utils.icd_validator import ICDValidator
from models.db import db, COL_DOCUMENTS

router = APIRouter()

@router.post("/validate-icd")
async def validate_icd_codes(
    document_id: str = Body(..., embed=True),
    revalidate: bool = Body(False, embed=True)
):
    """
    Validate ICD codes for a specific document
    """
    # Get document from database
    doc = await db.get_db()[COL_DOCUMENTS].find_one({"document_id": document_id})
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")
    
    analysis = doc.get("analysis", {})
    icd_items = analysis.get("icd_items", {})
    
    if not icd_items:
        raise HTTPException(status_code=400, detail="No ICD codes found in document")
    
    # Check if validation already exists and revalidate is False
    if not revalidate and "icd_validation" in analysis:
        return {
            "document_id": document_id,
            "validation_report": analysis["icd_validation"],
            "cached": True
        }
    
    # Get original text (you might need to reconstruct this from chunks)
    chunks = await db.get_db()["chunks"].find({"document_id": document_id}).to_list(length=None)
    original_text = " ".join([chunk.get("markdown_content", "") for chunk in chunks])
    
    # Validate ICD codes
    validator = ICDValidator()
    validation_results = validator.validate_icd_extraction(icd_items, original_text)
    validation_report = validator.generate_validation_report(validation_results)
    
    # Update document with validation results
    await db.get_db()[COL_DOCUMENTS].update_one(
        {"document_id": document_id},
        {"$set": {"analysis.icd_validation": validation_report}}
    )
    
    return {
        "document_id": document_id,
        "validation_report": validation_report,
        "cached": False
    }

@router.get("/icd-quality-metrics")
async def get_icd_quality_metrics(upload_id: str = None):
    """
    Get ICD code quality metrics across documents
    """
    query = {}
    if upload_id:
        query["upload_id"] = upload_id
    
    docs = await db.get_db()[COL_DOCUMENTS].find(query).to_list(length=None)
    
    if not docs:
        raise HTTPException(status_code=404, detail="No documents found")
    
    total_docs = len(docs)
    docs_with_validation = 0
    total_validity_score = 0
    total_confidence_score = 0
    common_issues = {}
    
    for doc in docs:
        validation = doc.get("analysis", {}).get("icd_validation")
        if validation:
            docs_with_validation += 1
            total_validity_score += validation.get("overall_validity", 0)
            total_confidence_score += validation.get("average_confidence", 0)
            
            # Count common issues
            for issue in validation.get("issues", []):
                issue_type = issue.split("]")[0] + "]" if "]" in issue else "General"
                common_issues[issue_type] = common_issues.get(issue_type, 0) + 1
    
    if docs_with_validation == 0:
        raise HTTPException(status_code=400, detail="No validated documents found")
    
    return {
        "total_documents": total_docs,
        "validated_documents": docs_with_validation,
        "average_validity_score": total_validity_score / docs_with_validation,
        "average_confidence_score": total_confidence_score / docs_with_validation,
        "common_issues": dict(sorted(common_issues.items(), key=lambda x: x[1], reverse=True)),
        "validation_coverage": docs_with_validation / total_docs
    }

@router.post("/compare-icd-extractions")
async def compare_icd_extractions(
    document_id1: str = Body(..., embed=True),
    document_id2: str = Body(..., embed=True)
):
    """
    Compare ICD extractions between two documents (useful for testing different prompts)
    """
    docs = await db.get_db()[COL_DOCUMENTS].find({
        "document_id": {"$in": [document_id1, document_id2]}
    }).to_list(length=2)
    
    if len(docs) != 2:
        raise HTTPException(status_code=404, detail="One or both documents not found")
    
    doc1 = next(d for d in docs if d["document_id"] == document_id1)
    doc2 = next(d for d in docs if d["document_id"] == document_id2)
    
    icd1 = doc1.get("analysis", {}).get("icd_items", {})
    icd2 = doc2.get("analysis", {}).get("icd_items", {})
    
    comparison = {
        "document1": document_id1,
        "document2": document_id2,
        "sections_comparison": {},
        "overall_similarity": 0
    }
    
    all_sections = set(icd1.keys()).union(set(icd2.keys()))
    total_similarity = 0
    
    for section in all_sections:
        items1 = icd1.get(section, [])
        items2 = icd2.get(section, [])
        
        codes1 = {item.get("icd_code") for item in items1 if isinstance(item, dict)}
        codes2 = {item.get("icd_code") for item in items2 if isinstance(item, dict)}
        
        common_codes = codes1.intersection(codes2)
        all_codes = codes1.union(codes2)
        
        similarity = len(common_codes) / len(all_codes) if all_codes else 1.0
        total_similarity += similarity
        
        comparison["sections_comparison"][section] = {
            "similarity": similarity,
            "common_codes": list(common_codes),
            "unique_to_doc1": list(codes1 - codes2),
            "unique_to_doc2": list(codes2 - codes1)
        }
    
    comparison["overall_similarity"] = total_similarity / len(all_sections) if all_sections else 0
    
    return comparison