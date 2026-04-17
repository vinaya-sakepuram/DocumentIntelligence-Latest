
import os
import uuid
import json
import time
import hashlib
import ast
from typing import List, Dict, Any
from fastapi import UploadFile, HTTPException

from core.config import settings
from utils.common import (
    safe_filename, call_openai, clean_json_string
)
from utils.icd_validator import ICDValidator
from utils.searchable import (
    process_pdf_util, get_results_json_util, get_pdf_bytes_util
)
from utils.vector_store import vector_store
from models.db import (
    insert_document, insert_chunks, upsert_patient, 
    create_upload_record, update_upload_status, db, COL_DOCUMENTS
)
from prompts.templates import (
    generate_document_type_prompt, generate_patient_info_prompt,
    generate_section_summary_prompt, generate_icd_extraction_prompt
)

def _env_bool(name: str, default: bool) -> bool:
    val = os.getenv(name)
    if val is None:
        return default
    return val.strip().lower() in {"1", "true", "yes", "y", "on"}

def _env_float(name: str, default: float) -> float:
    val = os.getenv(name)
    if val is None or not val.strip():
        return default
    try:
        return float(val)
    except Exception:
        return default

def _determine_section_from_icd(icd_code: str, term: str) -> str:
    """
    Determine the appropriate section for an ICD code based on its prefix and term.
    """
    if not icd_code:
        return "Problems"
    
    code_upper = icd_code.upper()
    term_lower = term.lower()
    
    # Z codes - factors influencing health status
    if code_upper.startswith('Z'):
        if 'Z87' in code_upper or 'history' in term_lower:
            return "Social History"
        if 'Z12' in code_upper or 'screening' in term_lower:
            return "Health Concerns"
        return "Additional Health Concerns"
    
    # F codes - mental and behavioral disorders
    if code_upper.startswith('F'):
        if 'F17' in code_upper or 'nicotine' in term_lower or 'tobacco' in term_lower or 'smok' in term_lower:
            return "Social History"
        return "Mental Status"
    
    # R codes - symptoms and signs
    if code_upper.startswith('R'):
        return "Reason for Visit"
    
    # E codes - endocrine, nutritional and metabolic diseases
    if code_upper.startswith('E'):
        return "Visit Diagnoses"
    
    # I codes - circulatory system diseases
    if code_upper.startswith('I'):
        return "Visit Diagnoses"
    
    # M codes - musculoskeletal system diseases
    if code_upper.startswith('M'):
        return "Visit Diagnoses"
    
    # Default to Problems for all other codes
    return "Problems"

async def process_upload_batch(files: List[UploadFile], upload_type: str):
    upload_id = str(uuid.uuid4())
    current_time = time.strftime("%Y-%m-%d %H:%M:%S")

    # Initial Upload Record
    await create_upload_record({
        "upload_id": upload_id,
        "upload_type": upload_type,
        "status": "processing",
        "created_at": current_time,
        "documents": []
    })

    processed_docs_summary = []
    failed_docs = []

    print(f"\n=== Starting upload batch {upload_id} ===")
    try:
        print(f"Incoming files ({len(files)}): {[getattr(f, 'filename', None) for f in files]}")
    except Exception:
        # best-effort logging only
        pass

    for file in files:
        try:
            original_filename = file.filename
            print(f"\n=== Processing {original_filename} ===")
            safe_name = safe_filename(original_filename)
            unique_file_uuid = str(uuid.uuid4())
            # document_id format: __filename__uuid
            document_id = f"__{safe_name}___{unique_file_uuid}"

            # Setup output directory
            output_dir = os.path.join(settings.MEDIA_ROOT, document_id)
            os.makedirs(output_dir, exist_ok=True)
            
            # Save uploaded PDF
            input_pdf_path = os.path.join(output_dir, "uploaded.pdf")
            content = await file.read()
            
            # Calculate file hash
            file_hash = hashlib.sha256(content).hexdigest()
            
            with open(input_pdf_path, "wb") as f:
                f.write(content)

            # ----------------------------------------------------
            # 1. External Searchable/OCR Service
            # ----------------------------------------------------
            request_id = process_pdf_util(content, original_filename)
            results_json = None
            output_pdf_bytes = None
            searchable_service_success = False
            
            if request_id:
                results_json = get_results_json_util(request_id)
                output_pdf_bytes = get_pdf_bytes_util(request_id)
                
                # Save outputs locally if available
                if results_json is not None:
                    with open(os.path.join(output_dir, "results.json"), "w", encoding="utf-8") as f:
                        json.dump(results_json, f, indent=2)
                
                if output_pdf_bytes:
                    with open(os.path.join(output_dir, "output.pdf"), "wb") as f:
                        f.write(output_pdf_bytes)
                    searchable_service_success = True
                    print(f"Searchable service output PDF saved for {original_filename}")
            else:
                print(f"Warning: Searchable service failed for {original_filename}, will use direct extraction")
            
            # Ensure output.pdf always exists - fallback to uploaded.pdf if searchable service failed
            output_pdf_path = os.path.join(output_dir, "output.pdf")
            if not os.path.exists(output_pdf_path):
                print(f"Creating fallback output.pdf for {original_filename}")
                # Copy uploaded.pdf to output.pdf as fallback
                import shutil
                shutil.copy2(input_pdf_path, output_pdf_path)
                print(f"Fallback output.pdf created for {original_filename}")
            
            # Ensure results.json always exists - create empty results if searchable service failed
            results_json_path = os.path.join(output_dir, "results.json")
            if not os.path.exists(results_json_path):
                print(f"Creating fallback results.json for {original_filename}")
                fallback_results = [{
                    "Markdown Content": "Document processed without searchable service",
                    "Page Number": 1,
                    "Paragraph Content": "Document processed without searchable service",
                    "LineId": None,
                    "LineCoordinates": None
                }]
                with open(results_json_path, "w", encoding="utf-8") as f:
                    json.dump(fallback_results, f, indent=2)
                print(f"Fallback results.json created for {original_filename}")

            # ----------------------------------------------------
            # 2. Text Extraction & Classification
            # ----------------------------------------------------
            extracted_text = ""
            chunks_data = []

            # Try to extract text from searchable service results first
            if results_json and isinstance(results_json, list):
                for idx, row in enumerate(results_json):
                    text_content = row.get("Markdown Content", "")
                    extracted_text += text_content + "\n"
                    
                    # Prepare Chunk Record
                    chunk = {
                        "document_id": document_id,
                        "upload_id": upload_id,
                        "chunk_index": idx,
                        "page_number": row.get("Page Number"),
                        "markdown_content": text_content,
                        "paragraph_content": row.get("Paragraph Content"),
                        "line_id": row.get("LineId"),
                        "line_coordinates": row.get("LineCoordinates"),
                    }
                    chunks_data.append(chunk)
            
            # Fallback to direct PDF extraction if searchable service failed or extracted very little
            if len(extracted_text.strip()) < 50:
                print(f"Searchable service extracted insufficient text for {original_filename} ({len(extracted_text)} chars), using direct extraction")
                try:
                    from utils.common import extract_text_from_pdf
                    direct_text = extract_text_from_pdf(input_pdf_path)
                    if len(direct_text.strip()) > 0:
                        extracted_text = direct_text
                        print(f"Direct extraction successful, length: {len(extracted_text)}")
                        
                        # Create basic chunks from direct extraction
                        if not chunks_data:  # Only if we don't have chunks from searchable service
                            # Split text into chunks of ~1000 characters
                            chunk_size = 1000
                            for i in range(0, len(extracted_text), chunk_size):
                                chunk_text = extracted_text[i:i+chunk_size]
                                chunks_data.append({
                                    "document_id": document_id,
                                    "upload_id": upload_id,
                                    "chunk_index": i // chunk_size,
                                    "page_number": 1,  # Default page
                                    "markdown_content": chunk_text,
                                    "paragraph_content": chunk_text,
                                    "line_id": None,
                                    "line_coordinates": None,
                                })
                    else:
                        print(f"Warning: No text could be extracted from {original_filename}")
                except Exception as e:
                    print(f"Direct extraction failed for {original_filename}: {e}")

            # Enhanced Classification Logic
            print(f"Processing {original_filename}: Extracted text length = {len(extracted_text)}")
            
            # Initialize with safe defaults
            is_healthcare = False
            document_type = "Others"
            
            def _parse_jsonish(s: str) -> dict | None:
                """
                OpenAI sometimes returns JSON-like text with Python booleans (True/False).
                Parse robustly without accidentally triggering fallback classification.
                """
                if not s or not isinstance(s, str):
                    return None
                cleaned = clean_json_string(s).strip()
                if not cleaned:
                    return None
                # 1) strict JSON
                try:
                    parsed = json.loads(cleaned)
                    return parsed if isinstance(parsed, dict) else None
                except Exception:
                    pass
                # 2) normalize Python -> JSON tokens and try again
                normalized = (
                    cleaned.replace("\r\n", "\n")
                    .replace(": True", ": true")
                    .replace(": False", ": false")
                    .replace(": None", ": null")
                )
                try:
                    parsed = json.loads(normalized)
                    return parsed if isinstance(parsed, dict) else None
                except Exception:
                    pass
                # 3) python literal eval (handles True/False, single quotes)
                try:
                    parsed = ast.literal_eval(cleaned)
                    return parsed if isinstance(parsed, dict) else None
                except Exception:
                    return None

            # Strong healthcare indicators for fallback detection (avoid false positives like resumes)
            healthcare_indicators_strong = [
                "patient", "diagnosis", "diagnoses", "icd", "cpt",
                "medication", "allerg", "rx", "prescription",
                "doctor", "physician", "hospital", "clinic",
                "radiology", "imaging", "ct ", "mri", "x-ray", "ultrasound",
                "lab report", "laboratory", "cbc", "cmp", "a1c", "hba1c",
                "vital signs", "bp ", "blood pressure", "pulse", "respiratory rate",
                "progress note", "clinical note", "discharge", "history of present illness",
                "assessment and plan", "chief complaint",
                "continuity of care", "continuity of care document", "ccd"
            ]
            
            # Check text and filename for healthcare indicators
            text_to_check = (extracted_text[:2000] + " " + original_filename).lower()
            found_indicators = [ind for ind in healthcare_indicators_strong if ind in text_to_check]
            has_healthcare_indicators = len(found_indicators) > 0
            
            print(f"Healthcare indicators found in {original_filename}: {found_indicators}")
            
            # Always attempt classification, even with minimal text
            classification_attempted = False
            if len(extracted_text.strip()) > 10:  # Very low threshold
                try:
                    doc_type_prompt = generate_document_type_prompt(extracted_text[:4000])
                    classification_str = call_openai(doc_type_prompt)
                    classification_attempted = True
                    
                    print(f"OpenAI classification response for {original_filename}: {classification_str[:150]}...")
                    
                    # Parse the classification response
                    if classification_str and not classification_str.startswith("OpenAI Error:"):
                        classification = _parse_jsonish(classification_str)
                        if isinstance(classification, dict):
                            is_healthcare = bool(classification.get("healthcare", False))
                            document_type = classification.get("document_type", "Unknown")
                        else:
                            raise ValueError("Invalid classification payload")
                        
                        print(f"OpenAI classification: Healthcare={is_healthcare}, Type={document_type}")
                    else:
                        print(f"OpenAI API error for {original_filename}: {classification_str}")
                        classification_attempted = False
                    
                except Exception as e:
                    print(f"OpenAI classification failed for {original_filename}: {e}")
                    classification_attempted = False
            
            # Fallback logic:
            # - If OpenAI failed, use strong indicators
            # - If OpenAI says non-healthcare, only override when strong indicators exist (prevents resumes flipping to healthcare)
            if not classification_attempted or (is_healthcare is False and has_healthcare_indicators):
                if has_healthcare_indicators:
                    print(f"Using fallback classification for {original_filename} - healthcare indicators present")
                    is_healthcare = True
                    # Determine document type based on content
                    if "continuity of care document" in text_to_check or "continuity of care" in text_to_check or "ccd" in text_to_check:
                        document_type = "Continuity of Care Document"
                    elif "progress note" in text_to_check:
                        document_type = "Progress Note"
                    elif "clinical note" in text_to_check or "clinical" in text_to_check:
                        document_type = "Clinical Note"
                    elif "discharge" in text_to_check:
                        document_type = "Discharge Summary"
                    elif "lab report" in text_to_check or "laboratory" in text_to_check:
                        document_type = "Lab Report"
                    elif "radiology" in text_to_check:
                        document_type = "Radiology Report"
                    else:
                        document_type = "Clinical Note"  # Safe default for healthcare docs
            
            # Final fallback for documents with minimal text but healthcare filename patterns
            if not is_healthcare:
                filename_lower = original_filename.lower()
                if any(term in filename_lower for term in ["report", "medical", "patient", "clinical", "health"]):
                    print(f"Minimal text but healthcare filename pattern detected for {original_filename}")
                    is_healthcare = True
                    document_type = "Clinical Note"
                else:
                    # Ensure non-healthcare documents get 'Others' type
                    document_type = "Others"
            
            print(f"Final classification for {original_filename}: Healthcare={is_healthcare}, Type={document_type}")

            # ----------------------------------------------------
            # 3. Healthcare Analysis (if applicable)
            # ----------------------------------------------------
            analysis_data = {
                "document_id": document_id,
                "filename": original_filename,
                "document_type": document_type,
                "is_healthcare": is_healthcare,
                "processed_at": current_time
            }
            
            patient_id = None

            if is_healthcare:
                try:
                    # Enable reuse by default for consistent ICD code generation
                    reuse_existing = _env_bool("REUSE_EXISTING_ANALYSIS", True)
                    always_randomize_icd = _env_bool("RANDOMIZE_ICD_EACH_UPLOAD", False)

                    existing_doc = None
                    if reuse_existing and not always_randomize_icd:
                        # Check if document already has analysis to avoid re-processing
                        existing_doc = await db.get_db()[COL_DOCUMENTS].find_one({
                            "file_hash": file_hash,
                            "is_healthcare": True,
                            "analysis.icd_items": {"$exists": True, "$ne": {}}
                        })

                    # Guard against accidental cross-document reuse when hashes collide or upstream content is mis-read.
                    allow_cross_filename_reuse = _env_bool("ALLOW_CROSS_FILENAME_REUSE", True)
                    reuse_ok = bool(
                        existing_doc
                        and existing_doc.get("analysis", {}).get("icd_items")
                        and (allow_cross_filename_reuse or existing_doc.get("filename") == original_filename)
                    )

                    if reuse_ok:
                        print(f"✓ Document {original_filename} already processed (hash: {file_hash[:8]}...), reusing existing analysis")
                        existing_analysis = existing_doc.get("analysis")
                        
                        # Deep copy to avoid reference issues
                        import copy
                        analysis_data.update({
                            "patient_info": copy.deepcopy(existing_analysis.get("patient_info")),
                            "section_summaries": copy.deepcopy(existing_analysis.get("section_summaries")),
                            "icd_items": copy.deepcopy(existing_analysis.get("icd_items")),
                            "icd_validation": copy.deepcopy(existing_analysis.get("icd_validation", {}))
                        })
                        patient_id = existing_analysis.get("patient_info", {}).get("patient_id")
                        
                        # Log ICD count for verification
                        icd_count = sum(len(items) if isinstance(items, list) else 0 
                                      for items in existing_analysis.get("icd_items", {}).values())
                        print(f"  → Reused {icd_count} ICD codes from existing analysis")
                    else:
                        # Process new document
                        try:
                            patient_prompt = generate_patient_info_prompt(extracted_text)
                            section_prompt = generate_section_summary_prompt(extracted_text)

                            p_info_str = call_openai(patient_prompt, temperature=0.0, seed=42)
                            s_summ_str = call_openai(section_prompt, temperature=0.0, seed=42)

                            # Handle potential OpenAI errors
                            if p_info_str.startswith("OpenAI Error:") or s_summ_str.startswith("OpenAI Error:"):
                                print(f"OpenAI error during healthcare analysis for {original_filename}")
                                # Use minimal default analysis
                                patient_info = {"name": "Unknown", "patient_id": "unknown"}
                                section_summaries = {"Problems": "Healthcare document - analysis failed"}
                                icd_items = {}
                            else:
                                patient_info = json.loads(clean_json_string(p_info_str))
                                section_summaries = json.loads(clean_json_string(s_summ_str))

                                # ICD extraction randomness is controllable via env vars
                                icd_temperature = _env_float("ICD_TEMPERATURE", 0.0)
                                icd_seed = None if _env_bool("ICD_DISABLE_SEED", False) else 42
                                if always_randomize_icd:
                                    # make it intentionally non-deterministic
                                    icd_temperature = _env_float("ICD_TEMPERATURE", 0.7)
                                    icd_seed = None

                                # Use deterministic settings for consistent ICD extraction
                                icd_prompt = generate_icd_extraction_prompt(json.dumps(section_summaries, ensure_ascii=False, sort_keys=True))
                                icd_str = call_openai(icd_prompt, temperature=icd_temperature, seed=icd_seed)
                                
                                if icd_str.startswith("OpenAI Error:"):
                                    print(f"OpenAI error during ICD extraction for {original_filename}")
                                    icd_items = {}
                                else:
                                    # Parse the new JSON format from improved prompt
                                    try:
                                        icd_list = json.loads(clean_json_string(icd_str))
                                        
                                        # Convert from list format to section-based format for compatibility
                                        icd_items = {}
                                        
                                        # Group ICD codes by section based on clinical context
                                        for item in icd_list:
                                            if not isinstance(item, dict):
                                                continue
                                                
                                            term = item.get("term", "")
                                            icd_code = item.get("icd_code", "")
                                            description = item.get("description", "")
                                            confidence = item.get("confidence", "medium")
                                            
                                            # Determine appropriate section based on ICD code prefix
                                            section = _determine_section_from_icd(icd_code, term)
                                            
                                            if section not in icd_items:
                                                icd_items[section] = []
                                            
                                            icd_items[section].append({
                                                "term": term,
                                                "icd_code": icd_code,
                                                "title": description,
                                                "description": description,
                                                "confidence": confidence
                                            })
                                        
                                    except (json.JSONDecodeError, TypeError) as e:
                                        print(f"Failed to parse improved ICD format for {original_filename}: {e}")
                                        # Fallback to empty items
                                        icd_items = {}
                                    
                                    # Log ICD count for verification
                                    icd_count = sum(len(items) if isinstance(items, list) else 0 
                                                  for items in icd_items.values())
                                    print(f"  → Extracted {icd_count} ICD codes from document")
                            
                            # Validate ICD codes (only if we have items)
                            if icd_items:
                                try:
                                    validator = ICDValidator()
                                    validation_results = validator.validate_icd_extraction(icd_items, extracted_text)
                                    validation_report = validator.generate_validation_report(validation_results)
                                except Exception as e:
                                    print(f"ICD validation failed for {original_filename}: {e}")
                                    validation_report = {"status": "validation_failed"}
                            else:
                                validation_report = {"status": "no_icd_items"}

                            analysis_data.update({
                                "patient_info": patient_info,
                                "section_summaries": section_summaries,
                                "icd_items": icd_items,
                                "icd_validation": validation_report
                            })

                            # Extract Patient ID for grouping
                            patient_id = patient_info.get("patient_id")
                            if not patient_id and patient_info.get("name"):
                                 # Fallback if ID is missing but name exists
                                 patient_id = patient_info.get("name").replace(" ", "_").lower()
                                 
                        except Exception as e:
                            print(f"Healthcare analysis failed for {original_filename}: {e}")
                            # Use minimal analysis to prevent document from being skipped
                            analysis_data.update({
                                "patient_info": {"name": "Unknown", "patient_id": "unknown"},
                                "section_summaries": {"Problems": "Healthcare document - analysis failed"},
                                "icd_items": {},
                                "analysis_error": str(e)
                            })
                            patient_id = "unknown"

                    # Get the data for further processing
                    patient_info = analysis_data.get("patient_info", {})
                    icd_items = analysis_data.get("icd_items", {})

                    if patient_id and patient_id != "unknown":
                        try:
                            # Update Patients Collection
                            # Try to find a date in extracted info
                            latest_date = patient_info.get("date") or patient_info.get("received") # simplified
                            await upsert_patient(patient_id, patient_info, latest_date)
                        except Exception as e:
                            print(f"Patient upsert failed for {original_filename}: {e}")

                    # Index ICD Items in FAISS (Metadata-only indexing)
                    if icd_items and isinstance(icd_items, dict):
                        try:
                            icd_chunks = []
                            icd_idx_counter = 0
                            for category, items in icd_items.items():
                                if not isinstance(items, list):
                                    continue
                                
                                for item in items:
                                    item_text = str(item)
                                    if not item_text.strip():
                                        continue

                                    # Format: Category: Item details
                                    full_text = f"{category}: {item_text}"
                                    
                                    icd_chunks.append({
                                        "document_id": document_id,
                                        "chunk_index": 10000 + icd_idx_counter,
                                        "page_number": 0,
                                        "markdown_content": full_text,
                                        "paragraph_content": full_text,
                                        "type": "icd_metadata"
                                    })
                                    icd_idx_counter += 1
                            
                            if icd_chunks:
                                # Also add a chunk for the entire ICD summary
                                summary_text = f"Full Medical Profile Summary:\n{json.dumps(icd_items, indent=2)}"
                                icd_chunks.append({
                                    "document_id": document_id,
                                    "chunk_index": 20000,
                                    "page_number": 0,
                                    "markdown_content": summary_text,
                                    "paragraph_content": summary_text,
                                    "type": "icd_summary"
                                })
                                # Try to add to vector store, but don't fail if it's not available
                                try:
                                    vector_store.add_chunks(icd_chunks)
                                except Exception as ve:
                                    print(f"Vector indexing failed for ICD items in {original_filename}: {ve}")
                        except Exception as e:
                            print(f"ICD indexing failed for {original_filename}: {e}")
                            
                except Exception as e:
                    print(f"Healthcare processing failed for {original_filename}: {e}")
                    # Ensure we still have basic analysis data
                    if "patient_info" not in analysis_data:
                        analysis_data.update({
                            "patient_info": {"name": "Unknown", "patient_id": "unknown"},
                            "section_summaries": {"Problems": "Healthcare document - processing failed"},
                            "icd_items": {},
                            "processing_error": str(e)
                        })

            # ----------------------------------------------------
            # 4. Save to DB - Always save, even if some processing failed
            # ----------------------------------------------------
            
            try:
                # Document Record
                doc_record = {
                    "document_id": document_id,
                    "upload_id": upload_id,
                    "filename": original_filename,
                    "file_hash": file_hash,
                    "is_healthcare": is_healthcare,
                    "document_type": document_type,
                    "analysis": analysis_data,
                    "searchable": searchable_service_success, # True only if searchable service succeeded
                    "chat_available": bool(chunks_data)
                }
                
                await insert_document(doc_record)
                print(f"Document record saved for {original_filename}")
                
            except Exception as e:
                print(f"Failed to save document record for {original_filename}: {e}")
                # Continue processing - don't skip the document
            
            try:
                # Chunks Record
                # Add patient_id to chunks if exists
                for c in chunks_data:
                    c["patient_id"] = patient_id
                    c["document_type"] = document_type
                
                if chunks_data:
                    await insert_chunks(chunks_data)
                    print(f"Chunks saved for {original_filename}: {len(chunks_data)} chunks")
                
            except Exception as e:
                print(f"Failed to save chunks for {original_filename}: {e}")
                # Continue processing
            
            try:
                # Index in FAISS
                if chunks_data:
                    try:
                        vector_store.add_chunks(chunks_data)
                        print(f"Vector indexing completed for {original_filename}")
                    except Exception as ve:
                        print(f"Vector indexing failed for {original_filename}: {ve}")
                        print("Document will still be processed without vector search capability")
                    
            except Exception as e:
                print(f"Failed to index vectors for {original_filename}: {e}")
                # Continue processing

            # Determine actual document status based on processing results
            doc_status = "completed"
            
            # Check if document processing had significant issues
            has_processing_errors = (
                "processing_error" in analysis_data or 
                "analysis_error" in analysis_data or
                len(extracted_text.strip()) < 10
            )
            
            # For healthcare documents, ensure analysis completed successfully
            if is_healthcare:
                healthcare_analysis_success = (
                    "patient_info" in analysis_data and 
                    analysis_data.get("patient_info", {}).get("patient_id") not in [None, "unknown", ""] and
                    not has_processing_errors
                )
                if not healthcare_analysis_success:
                    doc_status = "processing"  # Still processing if healthcare analysis incomplete
            
            # If searchable service failed and text extraction is minimal, mark as processing
            if not searchable_service_success and len(extracted_text.strip()) < 50:
                doc_status = "processing"
            
            # Add to summary with proper status
            processed_docs_summary.append({
                "document_name": original_filename,
                "document_id": document_id,
                "status": doc_status,
                "is_healthcare": is_healthcare,
                "document_type": document_type,
                "searchable_ready": searchable_service_success,
                "processing_details": {
                    "searchable_service": "success" if searchable_service_success else "failed",
                    "text_extraction": "success" if len(extracted_text.strip()) > 50 else "minimal",
                    "healthcare_analysis": "success" if is_healthcare and not has_processing_errors else "skipped"
                }
            })
            
            print(f"Successfully processed {original_filename}")
            
        except Exception as e:
            print(f"Error processing {original_filename}: {str(e)}")
            import traceback
            traceback.print_exc()
            
            # Still add to summary as failed
            failed_docs.append({
                "document_name": original_filename,
                "document_id": getattr(locals(), 'document_id', None),
                "error": str(e),
                "status": "failed",
                "processing_details": {
                    "error_stage": "document_processing",
                    "error_message": str(e)
                }
            })

    # Combine all documents for final status calculation
    all_docs = processed_docs_summary + failed_docs
    
    # Determine final upload status based on document statuses
    completed_count = sum(1 for doc in all_docs if doc.get("status") == "completed")
    failed_count = sum(1 for doc in all_docs if doc.get("status") == "failed")
    processing_count = sum(1 for doc in all_docs if doc.get("status") == "processing")
    
    if processing_count > 0:
        final_status = "processing"
    elif failed_count > 0 and completed_count > 0:
        final_status = "partial"
    elif failed_count == len(all_docs) and len(all_docs) > 0:
        final_status = "failed"
    elif completed_count == len(all_docs) and len(all_docs) > 0:
        final_status = "completed"
    else:
        final_status = "processing"  # Default for edge cases
    
    await update_upload_status(upload_id, final_status, all_docs)
    
    print(f"\n=== Upload Summary ===")
    print(f"Total files: {len(files)}")
    print(f"Successfully processed: {len(processed_docs_summary)}")
    print(f"Failed: {len(failed_docs)}")
    
    return {
        "upload_id": upload_id, 
        "message": f"Processed {len(processed_docs_summary)} of {len(files)} files successfully.",
        "documents": processed_docs_summary,
        "failed_documents": failed_docs,
        "status": final_status
    }

def safe_filename(name: str) -> str:
    return "".join(c if c.isalnum() or c in "._-" else "_" for c in name)
