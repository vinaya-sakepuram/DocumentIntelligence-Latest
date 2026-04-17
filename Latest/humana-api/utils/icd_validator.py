import json
import re
import os
from typing import Dict, List, Tuple, Optional
from dataclasses import dataclass
from difflib import SequenceMatcher
from pathlib import Path

@dataclass
class ValidationResult:
    is_valid: bool
    confidence_score: float
    issues: List[str]
    suggestions: List[str]

class ICDValidator:
    def __init__(self):
        # Load official ICD-10-CM codes from reference file
        self.reference_data = self._load_reference_data()
        self.valid_icd_codes = self.reference_data.get('icd_codes', {})
        self.common_mappings = self.reference_data.get('term_mappings', {})
        self.validation_rules = self.reference_data.get('validation_rules', [])
        
        # Load medical synonyms for enhanced term matching
        self.medical_synonyms = self._load_medical_synonyms()
        
    def _load_reference_data(self) -> Dict:
        """Load ICD reference data from JSON file"""
        reference_file = Path(__file__).parent / "icd_reference.json"
        
        if reference_file.exists():
            with open(reference_file, 'r', encoding='utf-8') as f:
                return json.load(f)
        else:
            # Fallback to sample data if reference file doesn't exist
            return {
                'icd_codes': self._get_sample_icd_codes(),
                'term_mappings': self._get_sample_mappings(),
                'validation_rules': []
            }
    
    def _get_sample_icd_codes(self) -> Dict[str, Dict]:
        """Sample ICD codes for fallback"""
        return {
            "E78.2": {"description": "Mixed hyperlipidemia", "category": "Endocrine", "is_billable": True},
            "I10": {"description": "Essential (primary) hypertension", "category": "Circulatory", "is_billable": True},
            "Z87.891": {"description": "Personal history of nicotine dependence", "category": "Factors", "is_billable": True},
            "M79.606": {"description": "Pain in leg, unspecified", "category": "Musculoskeletal", "is_billable": True},
            "R26.2": {"description": "Difficulty in walking, not elsewhere classified", "category": "Symptoms", "is_billable": True},
            "D50.9": {"description": "Iron deficiency anemia, unspecified", "category": "Blood", "is_billable": True},
            "E83.10": {"description": "Disorder of iron metabolism, unspecified", "category": "Endocrine", "is_billable": True},
            "D62": {"description": "Acute posthemorrhagic anemia", "category": "Blood", "is_billable": True},
            "E87.8": {"description": "Other disorders of electrolyte and fluid balance, not elsewhere classified", "category": "Endocrine", "is_billable": True}
        }
    
    def _get_sample_mappings(self) -> Dict[str, List[Dict]]:
        """Sample term mappings for fallback"""
        return {
            "mixed dyslipidemia": [{"icd_code": "E78.2", "confidence": 1.0}],
            "hypertension": [{"icd_code": "I10", "confidence": 1.0}],
            "former smoker": [{"icd_code": "Z87.891", "confidence": 1.0}],
            "leg pain": [{"icd_code": "M79.606", "confidence": 0.9}],
            "difficulty walking": [{"icd_code": "R26.2", "confidence": 0.9}],
            "iron deficiency": [{"icd_code": "D50.9", "confidence": 0.8}],
            "high ferritin": [{"icd_code": "E83.10", "confidence": 0.8}],
            "postoperative anemia": [{"icd_code": "D62", "confidence": 0.9}],
            "elevated chloride": [{"icd_code": "E87.8", "confidence": 0.8}]
        }
    
    def _load_medical_synonyms(self) -> Dict[str, List[str]]:
        """Load medical term synonyms for enhanced matching"""
        return {
            "hypertension": ["high blood pressure", "htn", "elevated blood pressure", "elevated bp"],
            "diabetes": ["diabetes mellitus", "dm", "high blood sugar", "hyperglycemia"],
            "myocardial infarction": ["heart attack", "mi", "cardiac infarction", "acute mi"],
            "hyperlipidemia": ["high cholesterol", "dyslipidemia", "elevated lipids", "high lipids"],
            "anemia": ["low blood count", "low hemoglobin", "low hgb", "low hematocrit"],
            "copd": ["chronic obstructive pulmonary disease", "emphysema", "chronic bronchitis"],
            "asthma": ["reactive airway disease", "bronchial asthma", "rad"],
            "obesity": ["overweight", "high bmi", "excessive weight"],
            "depression": ["major depressive disorder", "mdd", "depressive disorder"],
            "anxiety": ["anxiety disorder", "generalized anxiety", "gad"],
            "ckd": ["chronic kidney disease", "renal insufficiency", "kidney disease"],
            "chf": ["congestive heart failure", "heart failure", "cardiac failure"],
            "cad": ["coronary artery disease", "coronary heart disease", "ischemic heart disease"],
            "stroke": ["cva", "cerebrovascular accident", "brain attack"],
            "osteoarthritis": ["degenerative joint disease", "oa", "arthritis"],
            "gerd": ["acid reflux", "gastroesophageal reflux", "reflux disease"],
            "hypothyroidism": ["underactive thyroid", "low thyroid", "thyroid deficiency"],
            "hyperthyroidism": ["overactive thyroid", "high thyroid", "thyrotoxicosis"]
        }

    def validate_icd_extraction(self, extracted_data: Dict, original_text: str) -> Dict[str, ValidationResult]:
        """Validate extracted ICD codes against document content"""
        results = {}
        
        for section, items in extracted_data.items():
            if not isinstance(items, list):
                continue
                
            section_results = []
            for item in items:
                if isinstance(item, dict) and "icd_code" in item:
                    result = self._validate_single_icd(item, original_text, section)
                    section_results.append(result)
            
            # Aggregate section results
            if section_results:
                avg_confidence = sum(r.confidence_score for r in section_results) / len(section_results)
                all_valid = all(r.is_valid for r in section_results)
                all_issues = [issue for r in section_results for issue in r.issues]
                all_suggestions = [sugg for r in section_results for sugg in r.suggestions]
                
                results[section] = ValidationResult(
                    is_valid=all_valid,
                    confidence_score=avg_confidence,
                    issues=all_issues,
                    suggestions=all_suggestions
                )
        
        return results

    def _validate_single_icd(self, item: Dict, original_text: str, section: str) -> ValidationResult:
        """Validate a single ICD code mapping"""
        term = item.get("term", "").lower()
        icd_code = item.get("icd_code", "")
        title = item.get("title", "")
        
        issues = []
        suggestions = []
        confidence_score = 1.0
        
        # 1. Check if ICD code format is valid
        if not self._is_valid_icd_format(icd_code):
            issues.append(f"Invalid ICD code format: {icd_code}")
            confidence_score -= 0.3
        
        # 2. Check if ICD code exists in official list
        if icd_code not in self.valid_icd_codes:
            issues.append(f"ICD code {icd_code} not found in official code set (possible hallucination)")
            confidence_score -= 0.4
            suggestions.append(f"Verify code {icd_code} exists in official CMS ICD-10-CM database")
        else:
            # Check billability
            code_info = self.valid_icd_codes[icd_code]
            if not code_info.get("is_billable", True):
                issues.append(f"Code {icd_code} is not billable (too general)")
                confidence_score -= 0.2
                suggestions.append("Use more specific code if available")
        
        # 3. Check if term appears in original text (with synonym support)
        term_in_text = self._find_term_in_text_with_synonyms(term, original_text)
        if not term_in_text:
            issues.append(f"Term '{term}' not found in original document")
            confidence_score -= 0.5
            suggestions.append(f"Verify '{term}' is actually mentioned in the document")
        
        # 4. Validate term-to-ICD mapping
        mapping_valid = self._validate_term_mapping(term, icd_code)
        if not mapping_valid:
            issues.append(f"Questionable mapping: '{term}' -> {icd_code}")
            confidence_score -= 0.3
            suggestions.append(f"Consider alternative codes for '{term}'")
        
        # 5. Check for family history context
        family_history_issues = self._check_family_history_context(term, icd_code, original_text)
        if family_history_issues:
            issues.extend(family_history_issues)
            confidence_score -= 0.3
            suggestions.append(f"Consider using Z83.x family history code instead")
        
        # 6. Check for ruled-out diagnoses
        ruled_out_issues = self._check_ruled_out_context(term, original_text)
        if ruled_out_issues:
            issues.extend(ruled_out_issues)
            confidence_score -= 0.4
            suggestions.append(f"Verify '{term}' is an actual diagnosis, not ruled out")
        
        # 7. Check for symptom vs diagnosis appropriateness
        symptom_issues = self._check_symptom_vs_diagnosis(term, icd_code, section, original_text)
        if symptom_issues:
            issues.extend(symptom_issues)
            confidence_score -= 0.2
        
        # 8. Check for context appropriateness
        context_score = self._check_context_appropriateness(term, section, original_text)
        confidence_score *= context_score
        
        is_valid = len(issues) == 0 and confidence_score > 0.7
        
        return ValidationResult(
            is_valid=is_valid,
            confidence_score=max(0.0, confidence_score),
            issues=issues,
            suggestions=suggestions
        )

    def _is_valid_icd_format(self, code: str) -> bool:
        """Check if ICD code follows valid format"""
        # ICD-10-CM format: Letter + 2-3 digits + optional decimal + 1-4 more digits
        pattern = r'^[A-Z]\d{2,3}(\.\d{1,4})?$'
        return bool(re.match(pattern, code))

    def _find_term_in_text(self, term: str, text: str) -> bool:
        """Check if term or similar appears in original text"""
        text_lower = text.lower()
        term_lower = term.lower()
        
        # Direct match
        if term_lower in text_lower:
            return True
        
        # Fuzzy match for similar terms
        words = term_lower.split()
        for word in words:
            if len(word) > 3 and word in text_lower:
                return True
        
        return False
    
    def _find_term_in_text_with_synonyms(self, term: str, text: str) -> bool:
        """Check if term appears in document with synonym support"""
        text_lower = text.lower()
        term_lower = term.lower()
        
        # Direct match
        if term_lower in text_lower:
            return True
        
        # Check synonyms
        for base_term, synonyms in self.medical_synonyms.items():
            if base_term in term_lower or term_lower in base_term:
                for synonym in synonyms:
                    if synonym in text_lower:
                        return True
        
        # Fuzzy word matching (60% of words must match)
        term_words = term_lower.split()
        matched_words = sum(1 for word in term_words if len(word) > 3 and word in text_lower)
        
        return matched_words >= len(term_words) * 0.6

    def _validate_term_mapping(self, term: str, icd_code: str) -> bool:
        """Validate if term-to-ICD mapping is reasonable"""
        term_lower = term.lower()
        
        # Check against known mappings
        if term_lower in self.common_mappings:
            valid_codes = [mapping["icd_code"] for mapping in self.common_mappings[term_lower]]
            return icd_code in valid_codes
        
        # Check for partial matches
        for known_term, mappings in self.common_mappings.items():
            if known_term in term_lower or term_lower in known_term:
                valid_codes = [mapping["icd_code"] for mapping in mappings]
                if icd_code in valid_codes:
                    return True
        
        # If not in known mappings, check if ICD code exists and is reasonable
        if icd_code in self.valid_icd_codes:
            icd_info = self.valid_icd_codes[icd_code]
            description = icd_info.get("description", "").lower()
            
            # Simple keyword matching
            term_words = set(term_lower.split())
            desc_words = set(description.split())
            
            # If there's some overlap in keywords, consider it reasonable
            overlap = len(term_words.intersection(desc_words))
            return overlap > 0
        
        return False

    def _check_family_history_context(self, term: str, icd_code: str, text: str) -> List[str]:
        """Check if term appears in family history context"""
        issues = []
        text_lower = text.lower()
        term_lower = term.lower()
        
        # Family history indicators
        family_indicators = [
            "family history", "mother had", "father had", "sibling", "parent",
            "maternal", "paternal", "grandmother", "grandfather", "family hx"
        ]
        
        # Find term in text
        term_index = text_lower.find(term_lower)
        if term_index >= 0:
            # Check context around term (100 characters before and after)
            context_start = max(0, term_index - 100)
            context_end = min(len(text_lower), term_index + 100)
            context = text_lower[context_start:context_end]
            
            # Check if family history indicators are in context
            if any(indicator in context for indicator in family_indicators):
                # Should use Z83.x code for family history
                if not icd_code.startswith("Z83"):
                    issues.append(f"Term '{term}' appears in family history context - should use Z83.x code")
        
        return issues
    
    def _check_ruled_out_context(self, term: str, text: str) -> List[str]:
        """Check if term is ruled out or denied"""
        issues = []
        text_lower = text.lower()
        term_lower = term.lower()
        
        # Ruled-out indicators
        ruled_out_indicators = [
            "denies", "negative for", "ruled out", "no evidence of", "not present",
            "no history of", "absent", "unremarkable", "within normal limits", "wnl"
        ]
        
        # Find term in text
        term_index = text_lower.find(term_lower)
        if term_index >= 0:
            # Check context before term (50 characters)
            context_start = max(0, term_index - 50)
            context = text_lower[context_start:term_index + 50]
            
            # Check if ruled-out indicators are in context
            if any(indicator in context for indicator in ruled_out_indicators):
                issues.append(f"Term '{term}' may be ruled out or denied - verify it's an actual diagnosis")
        
        return issues
    
    def _check_symptom_vs_diagnosis(self, term: str, icd_code: str, section: str, text: str) -> List[str]:
        """Check if symptom is being coded as diagnosis inappropriately"""
        issues = []
        text_lower = text.lower()
        term_lower = term.lower()
        section_lower = section.lower()
        
        # Symptom indicators
        symptom_indicators = [
            "complains of", "reports", "presents with", "symptoms include",
            "patient states", "c/o", "chief complaint"
        ]
        
        # Diagnosis indicators
        diagnosis_indicators = [
            "diagnosed with", "diagnosis:", "impression:", "assessment:",
            "dx:", "final diagnosis"
        ]
        
        # If in diagnosis section, should be diagnoses not symptoms
        if "visit diagnoses" in section_lower or "problems" in section_lower:
            term_index = text_lower.find(term_lower)
            if term_index >= 0:
                # Check context before term
                context_start = max(0, term_index - 100)
                context = text_lower[context_start:term_index]
                
                # If symptom language but no diagnosis language
                has_symptom_language = any(indicator in context for indicator in symptom_indicators)
                has_diagnosis_language = any(indicator in context for indicator in diagnosis_indicators)
                
                if has_symptom_language and not has_diagnosis_language:
                    issues.append(f"Term '{term}' appears as symptom, not confirmed diagnosis")
        
        return issues
    
    def _check_context_appropriateness(self, term: str, section: str, text: str) -> float:
        """Check if the term is appropriate for the section context"""
        section_lower = section.lower()
        term_lower = term.lower()
        
        # Section-specific validation rules
        if "social history" in section_lower:
            # Should have Z codes or F17 (nicotine dependence)
            if any(word in term_lower for word in ["smoker", "alcohol", "tobacco", "drug"]):
                return 1.0
            return 0.8
        
        elif "visit diagnoses" in section_lower or "problems" in section_lower:
            # Should have actual diagnosis codes, not symptoms (R codes)
            if any(word in term_lower for word in ["diagnosis", "condition", "disease"]):
                return 1.0
            return 0.9
        
        elif "results" in section_lower:
            # Should have abnormal findings or R codes
            if any(word in term_lower for word in ["abnormal", "high", "low", "elevated"]):
                return 1.0
            return 0.8
        
        return 0.9

    def generate_validation_report(self, validation_results: Dict[str, ValidationResult]) -> Dict:
        """Generate a comprehensive validation report"""
        total_codes = sum(len(items) for items in validation_results.values() if hasattr(items, '__len__'))
        valid_codes = sum(1 for result in validation_results.values() if result.is_valid)
        
        avg_confidence = sum(result.confidence_score for result in validation_results.values()) / len(validation_results) if validation_results else 0
        
        all_issues = []
        all_suggestions = []
        
        for section, result in validation_results.items():
            for issue in result.issues:
                all_issues.append(f"[{section}] {issue}")
            for suggestion in result.suggestions:
                all_suggestions.append(f"[{section}] {suggestion}")
        
        return {
            "overall_validity": valid_codes / total_codes if total_codes > 0 else 0,
            "average_confidence": avg_confidence,
            "total_codes_validated": total_codes,
            "valid_codes": valid_codes,
            "issues": all_issues,
            "suggestions": all_suggestions,
            "section_results": {
                section: {
                    "is_valid": result.is_valid,
                    "confidence_score": result.confidence_score,
                    "issues_count": len(result.issues)
                }
                for section, result in validation_results.items()
            }
        }