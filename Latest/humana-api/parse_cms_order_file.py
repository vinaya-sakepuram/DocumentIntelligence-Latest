"""
Custom Parser for icd10cm_order_2026 File

This file has a specific format:
Line Number | Code | Billable Flag | Short Description | Long Description

Example:
00002 A000    1 Cholera due to Vibrio cholerae 01, biovar cholerae           Cholera due to Vibrio cholerae 01, biovar cholerae
"""

import json
import re
from pathlib import Path
from datetime import datetime

def parse_cms_order_file():
    """Parse the icd10cm_order_2026 file with custom format"""
    
    print("\n" + "=" * 80)
    print("PARSING icd10cm_order_2026 FILE")
    print("=" * 80)
    
    file_path = Path(__file__).parent / "utils" / "icd10cm_order_2026.txt"
    
    if not file_path.exists():
        print(f"[ERROR] File not found: {file_path}")
        return None
    
    print(f"\n[PARSE] Reading: {file_path.name}")
    print(f"[INFO] File size: {file_path.stat().st_size / 1024 / 1024:.1f} MB")
    
    icd_codes = {}
    
    with open(file_path, 'r', encoding='utf-8', errors='ignore') as f:
        lines = f.readlines()
    
    print(f"[INFO] Total lines: {len(lines):,}")
    
    for line_num, line in enumerate(lines, 1):
        line = line.strip()
        if not line:
            continue
        
        # Parse format: LineNum Code BillableFlag ShortDesc LongDesc
        # Example: 00002 A000    1 Cholera due to...
        
        # Extract parts using regex
        match = re.match(r'^(\d+)\s+([A-Z]\d+\.?\d*)\s+([01])\s+(.+)$', line)
        
        if match:
            line_number = match.group(1)
            code = match.group(2).strip()
            billable_flag = match.group(3)
            description = match.group(4).strip()
            
            # Add decimal point if needed (e.g., A000 -> A00.0)
            if len(code) > 3 and '.' not in code:
                code = code[:3] + '.' + code[3:]
            
            # Billable flag: 1 = billable, 0 = not billable
            is_billable = (billable_flag == '1')
            
            # Determine category
            category = get_category(code)
            
            icd_codes[code] = {
                "description": description,
                "category": category,
                "is_billable": is_billable
            }
        
        # Progress indicator
        if line_num % 10000 == 0:
            print(f"[PROGRESS] Processed {line_num:,} lines, found {len(icd_codes):,} codes")
    
    print(f"\n[OK] Parsed {len(icd_codes):,} codes")
    return icd_codes


def get_category(code):
    """Get category from code prefix"""
    if not code:
        return "Unknown"
    
    prefix = code[0]
    
    categories = {
        'A': 'Infectious', 'B': 'Infectious',
        'C': 'Neoplasms', 'D': 'Blood/Neoplasms',
        'E': 'Endocrine', 'F': 'Mental',
        'G': 'Nervous', 'H': 'Eye/Ear',
        'I': 'Circulatory', 'J': 'Respiratory',
        'K': 'Digestive', 'L': 'Skin',
        'M': 'Musculoskeletal', 'N': 'Genitourinary',
        'O': 'Pregnancy', 'P': 'Perinatal',
        'Q': 'Congenital', 'R': 'Symptoms',
        'S': 'Injury', 'T': 'Injury',
        'V': 'External', 'W': 'External',
        'X': 'External', 'Y': 'External',
        'Z': 'Factors'
    }
    
    return categories.get(prefix, 'Unknown')


def save_database(icd_codes):
    """Save to icd_reference.json"""
    
    ref_path = Path(__file__).parent / "utils" / "icd_reference.json"
    
    # Load existing term mappings
    term_mappings = {}
    try:
        with open(ref_path, 'r', encoding='utf-8') as f:
            data = json.load(f)
            term_mappings = data.get('term_mappings', {})
    except:
        pass
    
    # Backup
    if ref_path.exists():
        backup = ref_path.with_suffix('.json.backup_final')
        import shutil
        shutil.copy2(ref_path, backup)
        print(f"[BACKUP] Created: {backup.name}")
    
    # Save
    database = {
        "icd_codes": icd_codes,
        "term_mappings": term_mappings,
        "validation_rules": [
            {
                "rule": "icd_format",
                "pattern": "^[A-Z]\\d{2,3}(\\.\\d{1,4})?$",
                "description": "Valid ICD-10-CM format"
            }
        ],
        "last_updated": datetime.now().strftime("%Y-%m-%d"),
        "source": "CMS ICD-10-CM FY 2026 Order File",
        "total_codes": len(icd_codes),
        "note": "Complete ICD-10-CM database from icd10cm_order_2026"
    }
    
    print(f"\n[SAVE] Saving to: {ref_path}")
    
    with open(ref_path, 'w', encoding='utf-8') as f:
        json.dump(database, f, indent=2, ensure_ascii=False)
    
    print(f"[OK] Saved {len(icd_codes):,} codes")
    
    return ref_path


def show_statistics(icd_codes):
    """Show statistics"""
    
    print("\n" + "=" * 80)
    print("DATABASE STATISTICS")
    print("=" * 80)
    
    categories = {}
    billable = 0
    
    for code, info in icd_codes.items():
        cat = info['category']
        categories[cat] = categories.get(cat, 0) + 1
        if info['is_billable']:
            billable += 1
    
    print(f"\nTotal Codes: {len(icd_codes):,}")
    print(f"Billable: {billable:,}")
    print(f"Non-Billable: {len(icd_codes) - billable:,}")
    
    print("\nTop 10 Categories:")
    for cat, count in sorted(categories.items(), key=lambda x: x[1], reverse=True)[:10]:
        print(f"  {cat:20s}: {count:6,} codes")
    
    print("\n" + "=" * 80)


def main():
    """Main function"""
    
    print("\n" + "=" * 80)
    print("CUSTOM PARSER FOR icd10cm_order_2026")
    print("=" * 80)
    
    # Parse
    icd_codes = parse_cms_order_file()
    
    if not icd_codes:
        print("\n[ERROR] Failed to parse file")
        return
    
    if len(icd_codes) < 50000:
        print(f"\n[WARNING] Only found {len(icd_codes):,} codes (expected 70,000+)")
        response = input("Continue anyway? (y/n): ")
        if response.lower() != 'y':
            print("[CANCELLED]")
            return
    
    # Save
    output_path = save_database(icd_codes)
    
    # Statistics
    show_statistics(icd_codes)
    
    # Result
    print("\n" + "=" * 80)
    if len(icd_codes) >= 50000:
        print("✅ SUCCESS! Complete database imported!")
    else:
        print("⚠️ PARTIAL import completed")
    print("=" * 80)
    
    print(f"\nDatabase: {output_path}")
    print(f"Total Codes: {len(icd_codes):,}")
    
    if len(icd_codes) >= 50000:
        print("\n✅ You now have ALL ICD-10-CM codes!")
    else:
        print(f"\n⚠️ You have {len(icd_codes):,} codes")
    
    print("\nNext: python simple_audit.py")
    print()


if __name__ == "__main__":
    main()
