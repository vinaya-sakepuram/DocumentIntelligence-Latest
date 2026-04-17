
def generate_patient_info_prompt(extracted_text):
    return f"""
You are a document parser. Extract **patient and document metadata** from the following text.

Return this structure as a JSON:
{{
  "name": "",
  "phone": "",
  "dob": "",
  "gender": "",
  "age": "",
  "patient_id": "",
  "type": "",
  "source": "",
  "received": "",
  "modified": ""
}}

Text:
---
{extracted_text}
"""

def generate_section_summary_prompt(extracted_text):
    return f"""
You are a clinical document formatter and ICD-10 coding assistant.

Your task is to **strictly extract and format only those sections that are actually present in the given clinical text**.

### Instructions:

1. The clinical text may contain any of the following 22 known sections:

   - Encounter Details
   - Reason for Visit
   - Social History
   - Functional Status
   - Mental Status
   - Miscellaneous Notes
   - Plan of Treatment
   - Goals
   - Visit Diagnoses
   - Additional Health Concerns
   - Care Teams
   - Problems
   - Allergies and Adverse Reactions
   - Medications
   - Procedures
   - Results
   - Vital Signs
   - Encounters
   - Health Concerns
   - Assessments
   - Medical Equipment

2. From the above list, extract **only those sections that are explicitly or implicitly present** in the `extracted_text`. Do not invent or hallucinate content.

3. For each present section:
   - Reformat the section content into a **clear and readable paragraph**.
   - Preserve **all clinical facts**, such as:
     - Patient complaints, diagnoses, symptoms
     - Physician names and facilities
     - Lab results and values
     - Treatment or medication plans
     - Dates, times, and any observations
   - If medical conditions or findings are stated (e.g., "leg pain"), include those **with ICD-10 mappings** where possible.

4. If a section **is not found at all** (by heading or by context), include it in the final output but set its value as an **empty string** (`""`).

5. For known medical terms, include:
   - `"term"`: as found in text
   - `"icd_code"`: ICD-10-CM code (accurately mapped)
   - `"title"`: short ICD-10 title
   - `"description"`: (if available) clinical context using CMS definitions

6. Do not group multiple sections together. Keep each section **independent** even if content overlaps.

---

### Output Format:

Return a valid JSON with the **following 22 keys**, each mapped to its corresponding paragraph if found, or an empty string if not:

```json
{{
  "Encounter Details": "",
  "Reason for Visit": "",
  "Social History": "",
  "Functional Status": "",
  "Mental Status": "",
  "Miscellaneous Notes": "",
  "Plan of Treatment": "",
  "Goals": "",
  "Visit Diagnoses": "",
  "Additional Health Concerns": "",
  "Care Teams": "",
  "Problems": "",
  "Allergies and Adverse Reactions": "",
  "Medications": "",
  "Procedures": "",
  "Results": "",
  "Vital Signs": "",
  "Encounters": "",
  "Health Concerns": "",
  "Assessments": "",
  "Medical Equipment": ""
}}

Text:
---
{extracted_text}
"""


def generate_document_type_prompt(text_sample):
    return f"""
You are a clinical document classifier.

Your job is to **detect and classify** the type of document from the given content **and determine whether it is healthcare-related**.

### Instructions

1. First, determine if the content is **healthcare-related**.

   * If the content contains medical, clinical, patient care, diagnostic, treatment, prescription, laboratory, radiology, hospital, or healthcare-administration information, mark Healthcare as **True**.
   * If the content is unrelated to healthcare (e.g., finance, legal, engineering, general text), mark Healthcare as **False**.

2. Only if Healthcare is **True**, classify the document type.

   * **Do not guess.** Select a document type only if it is **explicitly stated or strongly implied**.
   * Look for headings or phrases such as "Document Type", "Clinical Note", "Progress Note", "Discharge Summary", "Radiology Report", etc.
   * If Healthcare is **False**, Document Type must be **NA**.

### Allowed Document Types

* Discharge Summary
* Radiology Report
* Continuity of Care Document
* Lab Report
* Progress Note
* Clinical Note
* Prescription
* Others

### Output Format (strict)

Return exactly json with the following keys & values and nothing else:
{{
    "healthcare": True / False,
    "document_type": <one of the allowed types or NA>
}}

### Document Content

{text_sample}
"""


def generate_icd_extraction_prompt(extracted_text):
    return f"""
You are an expert medical coding assistant specialized in ICD-10-CM.

A medical document has been processed and clinical information is extracted.

Your task is to identify relevant clinical concepts and generate accurate ICD-10-CM codes.

INSTRUCTIONS:

1. Identify:
   - Diagnoses (confirmed or chronic conditions)
   - Relevant risk factors (e.g., smoking, obesity)
   - Screening encounters (if explicitly mentioned)

2. Generate ICD-10-CM codes for:
   - Confirmed conditions
   - Clearly documented chronic habits (e.g., long-term smoking → nicotine dependence)
   - Explicit screening purposes (e.g., screening for colon cancer → Z12.11)

3. DO NOT generate codes for:
   - Procedures alone (e.g., colonoscopy, biopsy)
   - Administrative details
   - Completely absent conditions (e.g., "no alcohol use") → ignore unless relevant Z code is appropriate
   - Ruled-out diagnoses (e.g., "denies chest pain", "negative for diabetes")
   - Family history (use Z83.x codes only if explicitly about family history)

4. IMPORTANT HANDLING RULES:
   - If long-term daily smoking is mentioned → assign appropriate nicotine dependence code (F17.*)
   - If screening purpose is clearly stated → assign appropriate Z12.* code
   - If family history mentioned → use Z83.x codes (e.g., Z83.3 for family history of diabetes)
   - If no diagnosis is listed but meaningful clinical info exists (like smoking), still generate codes

5. CODE SPECIFICITY REQUIREMENTS (CRITICAL):
   - NEVER use 3-character category codes without decimals
   - Always use the MOST SPECIFIC code available
   - Examples of CORRECT specificity:
     ✓ Benign prostatic hyperplasia → N40.0 (without LUTS) or N40.1 (with LUTS) - NOT N40
     ✓ Leg pain → M79.605 (unspecified), M79.661 (right), or M79.662 (left) - NOT M79.6
     ✓ Diabetes → E11.9 (without complications) or E11.65 (with hyperglycemia) - NOT E11
     ✓ Osteoarthritis of knee → M17.11 (right) or M17.12 (left) - NOT M17
     ✓ Hypertension → I10 (this is already specific enough)
     ✓ Mixed hyperlipidemia → E78.2 (specific)

6. CONTEXT VALIDATION:
   - Verify the condition is actually present (not denied or ruled out)
   - Check if it's patient's condition or family history
   - Ensure it's a diagnosis, not just a symptom being investigated
   - Examples:
     ✗ "Patient denies chest pain" → DO NOT code chest pain
     ✗ "Mother had diabetes" → Use Z83.3 (family history), NOT E11.9
     ✓ "Patient has diabetes" → Use E11.9 or more specific
     ✓ "History of smoking" → Use Z87.891 (personal history)

7. VALIDATION STEP (CRITICAL):
   - Ensure each ICD code matches the meaning correctly
   - Verify code has adequate specificity (usually 4-7 characters)
   - Verify the condition is actually present in the patient
   - If mismatch → correct it
   - If unsure → skip that item (do NOT return invalid codes)
   - Double-check you're not coding ruled-out conditions

OUTPUT FORMAT (STRICT JSON ARRAY):
[
  {{
    "term": "<clinical concept>",
    "icd_code": "<ICD-10-CM code with proper specificity>",
    "description": "<official description>",
    "confidence": "high/medium/low"
  }}
]

FINAL RULE:
Return all valid ICD-10-CM codes supported by the document. Do not return empty unless absolutely no relevant clinical information exists.
Only code conditions that are actually present in the patient - not ruled out, not family history (unless using Z codes).

Text:
---
{extracted_text}
"""

def generate_insight_prompt(context_data: list) -> str:
    """
    Generates a detailed instruction prompt for analyzing a batch of patient documents.
    Input is a list of document dictionaries loaded from data.json.
    """
    return f"""
You are a senior healthcare analyst and medical language AI assistant.

Attached are a list of example health documents, with document types mentioned. Based on this data, step-by-step, do the following:

### Instructions:

1. Understand the example documents and the patterns of data furnished based on the "Document Type" specified.

2. For each document type found, answer:
   - What topics are discussed in these types?
   - What is the purpose of each topic?
   - How can care providers or clinicians benefit from this information?


4. For each document, summarize:
   - What insights can be derived about the patient?
   - How can providers benefit from these insights?

5. Predictive Potential:
   - Can any predictions be made from the document?
   - If yes, what are they?
   - What additional documents (if any) would strengthen those predictions?

6. Multi-Document Insights:
   - If three documents of types are provided for the **same patient**, how can they be combined?
   - How can this help care providers give better service?

7. Patient Analytics:
   - What kinds of patient analytics can be performed using these documents?

### Documents:

```json
{context_data}
"""

def generate_reflective_analysis_prompt(data_json):
    return f"""
You are a healthcare data analyst.

Your task is to reflect on the process of analyzing clinical documents.

Use the attached patient document data below and follow the steps strictly before generating your analysis.

---

📌 **Instructions (Answer in Markdown):**

1. **Approach Definition**
    - What strategies will you use to identify document patterns based on type?
    - How will you determine and explain the topics and their clinical relevance?
    - What criteria will you apply to describe document contents clearly?
    - What frameworks will you use to derive patient insights and provider benefits?
    - How will you decide if predictions are possible and what data is needed?
    - How will you relate multiple document types for the same patient to generate holistic insights and analytics?

2. **Justify each approach**: Clearly explain why each step was chosen.

3. **Then perform the actual analysis** on the input data.

---

📂 **Input Data (JSON structure)**:
```json
{data_json}
"""
