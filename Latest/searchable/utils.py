import os
import io
from pdf2image import convert_from_path
from reportlab.pdfgen import canvas
from reportlab.lib.units import inch
from reportlab.lib.pagesizes import A4
from PIL import Image

from azure.ai.documentintelligence import DocumentIntelligenceClient
from azure.core.credentials import AzureKeyCredential
from azure.ai.documentintelligence.models import DocumentContentFormat
import pandas as pd
import re
import numpy as np


def adding_paragraphs_to_markdown(result, document_type="pdf"):
    try:
        document_type = document_type.lower()
        accepted_document_types = ["pdf"]
        if document_type not in accepted_document_types:
            raise ValueError(f"Document type {document_type} is not accepted. Accepted types are: {', '.join(accepted_document_types)}")

        df = pd.DataFrame(result["content"].split("\n"), columns=["Markdown Content"])
        df[['ParagraphID', 'Bounding Box']] = pd.NA
        df['Markdown Content'] = df['Markdown Content'].fillna('').astype(str)
        df['Position'] = df.index
        df['LineLength'] = df['Markdown Content'].str.len()
        df['CharacterContribution'] = df['LineLength'] + 1
        df['CumulativeEnd'] = df['CharacterContribution'].cumsum()
        df['CumulativeStart'] = df['CumulativeEnd'].shift(1, fill_value=0)
        df['ParagraphID'] = df['ParagraphID'].astype("Int64")

        for paragraph_id, paragraph in enumerate(result.paragraphs, 0):
            if not paragraph["spans"]:
                continue
            span = paragraph["spans"][0]
            length = span["length"]
            offset = span["offset"]
            content = paragraph["content"]
            page_number = paragraph["boundingRegions"][0]["pageNumber"]
            polygon = paragraph["boundingRegions"][0]["polygon"]
            x1, y1 = polygon[0], polygon[1]
            x2, y2 = polygon[4], polygon[5]
            char_index_start = offset
            char_index_end = offset + length
            relevant_indices = df[(df['CumulativeStart'] < char_index_end) & (df['CumulativeEnd'] > char_index_start)].index

            if relevant_indices.empty:
                continue
            df.loc[relevant_indices, 'ParagraphID'] = paragraph_id
            df.loc[relevant_indices, 'Paragraph Content'] = content
            df.loc[relevant_indices, 'Page Number'] = page_number
            df.loc[relevant_indices, 'X1'] = x1
            df.loc[relevant_indices, 'Y1'] = y1
            df.loc[relevant_indices, 'X2'] = x2
            df.loc[relevant_indices, 'Y2'] = y2
            for individual_index in relevant_indices:
                df.at[individual_index, 'Bounding Box'] = polygon

        df['LineID'] = df['ParagraphID'].notna().cumsum().where(df['ParagraphID'].notna())
        df['LineID'] = df['LineID'].astype("Int64")
        df['Page Number'] = df['Page Number'].astype("Int64")
        df['Markdown Content with IDs'] = df.apply(
            lambda row: f"{row['Markdown Content']} [{row['LineID']}]" if pd.notna(row['LineID']) else row['Markdown Content'], axis=1)
        return df
    except Exception as e:
        raise

def classify_markdown_elements(markdown_line: str):
    try:
        line = markdown_line.strip()
        classifications = {
            'H1': "", 'H2': "", 'H3': "", 'H4': "", 'H5': "", 'H6': "",
            'TableStart': False, 'TableEnd': False, 'PageBreak': False, 'PageNumber': False,
            'PageFooter': False, 'PageHeader': False, 'FigureStart': False, 'FigureEnd': False
        }
        header_match = re.match(r'^(#{1,6})\s+', line)
        if header_match:
            header_level = len(header_match.group(1))
            classifications[f'H{header_level}'] = markdown_line
            return classifications
        if line == '<table>':
            classifications['TableStart'] = True
        elif line == '</table>':
            classifications['TableEnd'] = True
        elif line == '<!-- PageBreak -->':
            classifications['PageBreak'] = True
        elif line.startswith('<!-- PageNumber="') and line.endswith('" -->'):
            classifications['PageNumber'] = True
        elif line.startswith('<!-- PageFooter="') and line.endswith('" -->'):
            classifications['PageFooter'] = True
        elif line.startswith('<!-- PageHeader="') and line.endswith('" -->'):
            classifications['PageHeader'] = True
        elif line == '<figure>':
            classifications['FigureStart'] = True
        elif line == '</figure>':
            classifications['FigureEnd'] = True
        return classifications
    except Exception as e:
        raise

def flatten_lists(series):
    try:
        result = []
        for item in series:
            if isinstance(item, list):
                result.extend(item)
            elif pd.notna(item):  # Only append non-null single values
                result.append(item)
        return result
    except Exception as e:
        raise

def get_coordinates_for_ids(id_list, bounding_box_dict):
    try:
        result = {pid: bounding_box_dict[pid] for pid in id_list if pid in bounding_box_dict}
        return result
    except Exception as e:
        raise

def extract_region_from_polygon(pdf_path, page_number, polygon, output_filename, output_folder):
    """Extract image region from PDF based on polygon coordinates"""
    try:
        print(f"Opening PDF: {pdf_path}")
        # Open the PDF
        doc = fitz.open(pdf_path)
        print(f"PDF opened successfully. Total pages: {len(doc)}")
        
        if page_number > len(doc):
            print(f"Error: Page {page_number} does not exist. PDF has {len(doc)} pages.")
            doc.close()
            return None
            
        page = doc[page_number - 1]  # page_number is 1-based
        print(f"Processing page {page_number}")

        # Get page size
        width, height = page.rect.width, page.rect.height
        print(f"Page dimensions: {width} x {height}")
        print(f"Input polygon: {polygon}")
        
        # Convert polygon to absolute coordinates
        # The polygon appears to be in inches, convert to points (1 inch = 72 points)
        abs_polygon = []
        for i in range(0, len(polygon), 2):
            x = polygon[i] * 72  # Convert inches to points
            y = polygon[i+1] * 72  # Convert inches to points
            abs_polygon.append((x, y))
        
        print(f"Absolute polygon coordinates: {abs_polygon}")

        # Create a rectangle from the polygon (bounding box)
        xs, ys = zip(*abs_polygon)
        rect = fitz.Rect(min(xs), min(ys), max(xs), max(ys))
        print(f"Bounding rectangle: {rect}")

        # Ensure the rectangle is within page bounds
        page_rect = page.rect
        rect = rect & page_rect  # Intersection with page
        print(f"Clipped rectangle: {rect}")
        
        if rect.is_empty:
            print("Error: Rectangle is empty after clipping to page bounds")
            doc.close()
            return None

        # Extract the region as an image
        # Increase resolution for better quality
        matrix = fitz.Matrix(2, 2)  # 2x zoom for better quality
        pix = page.get_pixmap(matrix=matrix, clip=rect)
        
        output_path = os.path.join(output_folder, output_filename)
        pix.save(output_path)
        print(f"Region saved to {output_path}")
        print(f"Image dimensions: {pix.width} x {pix.height}")
        
        # Clean up
        pix = None
        doc.close()
        
        return output_path
        
    except Exception as e:
        print(f"Error in extract_region_from_polygon: {str(e)}")
        import traceback
        traceback.print_exc()
        if 'doc' in locals():
            doc.close()
        return None

async def process_result(result, pdf_path="", file_name="", patient_data=""):
    """Text-only process_result function (image processing removed)"""

    # Step 1: Original text processing
    df = adding_paragraphs_to_markdown(result=result, document_type="pdf")
    print("adding_paragraphs_to_markdown completed.")

    # Apply the function to the 'Markdown Content' column
    classifications_series = df['Markdown Content'].apply(classify_markdown_elements)

    # Convert the Series of dictionaries into a new DataFrame
    df_classifications = pd.DataFrame(classifications_series.tolist(), index=df.index)
    print("classify_markdown_elements completed.")

    # Concatenate the new classification columns with the original DataFrame
    df = pd.concat([df, df_classifications], axis=1)
    print("Remove all rows with True in PageNumber Started")

    # Remove all rows with True in "PageNumber"
    df = df[~df["PageNumber"]]

    # Group by 'ParagraphID' and 'Page Number' and aggregate the content
    print("Group by 'ParagraphID' and 'Page Number' and aggregate the content")
    df_grouped = df.groupby(['ParagraphID', 'Page Number']).agg({
        "Markdown Content": lambda x: "\n".join(x),
        "Markdown Content with IDs": lambda x: "\n".join(x),
        "Paragraph Content": lambda x: x.iloc[0] if any(x) else "",
        "H1": lambda x: "\n".join(x) if any(x) else "",
        "H2": lambda x: "\n".join(x) if any(x) else "",
        "H3": lambda x: "\n".join(x) if any(x) else "",
        "H4": lambda x: "\n".join(x) if any(x) else "",
        "H5": lambda x: "\n".join(x) if any(x) else "",
        "H6": lambda x: "\n".join(x) if any(x) else "",
        "TableStart": lambda x: any(x),
        "TableEnd": lambda x: any(x),
        "PageBreak": lambda x: any(x),
        "PageNumber": lambda x: any(x),
        "PageFooter": lambda x: any(x),
        "PageHeader": lambda x: any(x),
        "FigureStart": lambda x: any(x),
        "FigureEnd": lambda x: any(x),
        "LineID": lambda x: [int(i) for i in x if pd.notna(i)]
    }).reset_index()
    
    print(f"After first grouping, sample LineID: {df_grouped['LineID'].iloc[0] if len(df_grouped) > 0 else 'No data'}")

    # Clean header columns
    levels = [f'H{i}' for i in range(1, 7)]
    df_grouped[levels] = (
        df_grouped[levels]
        .fillna('')
        .astype(str)
        .apply(lambda s: s.str.strip())
    )

    # Clear deeper headers when higher-level header appears
    for i, col in enumerate(levels):
        deeper = levels[i + 1:]
        if deeper:
            df_grouped.loc[df_grouped[col] != '', deeper] = ''

    # Forward-fill active headers
    active_cols = [f'Active {h}' for h in levels]
    df_grouped[active_cols] = (
        df_grouped[levels]
        .replace('', np.nan)
        .ffill()
    )

    # Build full header path
    df_grouped['FullPath'] = df_grouped[active_cols].apply(
        lambda r: ' -> '.join(r.dropna()), axis=1
    )

    # Remove pure header rows (but keep their LineID data)
    df_grouped['_hdrs'] = (
        df_grouped[levels]
        .fillna('')
        .agg(' '.join, axis=1)
    )
    # Only remove rows where the markdown content is EXACTLY the header text (pure header rows)
    print(f"Before removing header rows: {len(df_grouped)} rows")
    df_grouped = df_grouped[~((df_grouped['Markdown Content'].str.strip() == df_grouped['_hdrs'].str.strip()) & (df_grouped['_hdrs'].str.strip() != ''))]
    print(f"After removing header rows: {len(df_grouped)} rows")
    df_grouped.drop(columns=['_hdrs'], inplace=True)

    # Group by FullPath and Page Number
    print(f"Before second grouping, sample LineID from df_grouped: {df_grouped['LineID'].iloc[0] if len(df_grouped) > 0 else 'No data'}")
    df_full_grouped = df_grouped.groupby(['FullPath', 'Page Number']).agg({
        "Markdown Content": lambda x: "\n".join(x),
        "Markdown Content with IDs": lambda x: "\n".join(x),
        "Paragraph Content": lambda x: "\n".join(x),
        "ParagraphID": lambda x: flatten_lists(x),
        "LineID": lambda x: flatten_lists(x)
    }).reset_index()
    
    print(f"After second grouping, sample LineID: {df_full_grouped['LineID'].iloc[0] if len(df_full_grouped) > 0 else 'No data'}")
    print(f"Sample LineID length: {len(df_full_grouped['LineID'].iloc[0]) if len(df_full_grouped) > 0 else 0}")

    # ParagraphIDMax for ordering
    df_full_grouped["ParagraphIDMax"] = df_full_grouped["ParagraphID"].apply(
        lambda x: max(x) if x else None
    )

    # Sort and assign ChunkID
    df_full_grouped = df_full_grouped.sort_values(
        by=["ParagraphIDMax", "Page Number"]
    )
    df_full_grouped['ChunkID'] = range(1, len(df_full_grouped) + 1)

    # Step 2: Coordinate processing (text only)

    # LineID bounding boxes
    df_line_id_bounding_box = df.groupby("LineID").agg({
        "Bounding Box": lambda x: list(set(tuple(i) for i in x))
    }).reset_index()

    line_id_bounding_box_dict = (
        df_line_id_bounding_box
        .set_index("LineID")["Bounding Box"]
        .to_dict()
    )

    df_full_grouped['LineIDCoordinates'] = df_full_grouped['LineID'].apply(
        lambda id_list: get_coordinates_for_ids(id_list, line_id_bounding_box_dict)
    )

    # ParagraphID bounding boxes
    df_paragraph_id_bounding_box = df.groupby("ParagraphID").agg({
        "Bounding Box": lambda x: list(set(tuple(i) for i in x))
    }).reset_index()

    paragraph_id_bounding_box_dict = (
        df_paragraph_id_bounding_box
        .set_index("ParagraphID")["Bounding Box"]
        .to_dict()
    )

    def flatten_paragraph_id_coordinates(coord_dict):
        if not isinstance(coord_dict, dict):
            return []
        return [list(box) for boxes in coord_dict.values() for box in boxes]

    df_full_grouped['ParagraphIDCoordinates'] = df_full_grouped['ParagraphID'].apply(
        lambda id_list: flatten_paragraph_id_coordinates(
            get_coordinates_for_ids(id_list, paragraph_id_bounding_box_dict)
        )
    )

    print(f"Processing completed. Total text chunks: {len(df_full_grouped)}")

    return df_full_grouped


