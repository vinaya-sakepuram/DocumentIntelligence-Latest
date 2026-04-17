Document Intelligence - Latest
A comprehensive document processing and analysis platform built with FastAPI, React, and Azure AI services. This application provides intelligent document processing, searchable PDF generation, and medical document analysis capabilities.

Features
Core Services
Document Intelligence API - Advanced document processing and analysis

Searchable PDF Service - Convert documents to searchable PDFs with OCR

Medical Document Analysis - Specialized processing for healthcare documents

ICD Code Validation - Medical coding validation and verification

Vector Search - Semantic search capabilities for documents

Key Capabilities
PDF to searchable PDF conversion

OCR text extraction using Azure Document Intelligence

Medical document analysis and ICD code extraction

Vector-based document search

Real-time document processing

RESTful API endpoints
Backend
FastAPI - Modern Python web framework

Azure Document Intelligence - OCR and document analysis

Azure OpenAI - AI-powered text processing

PyMuPDF (fitz) - PDF manipulation

FAISS - Vector similarity search

MongoDB - Database storage

Pandas - Data processing

Frontend
React - User interface framework

Material-UI - Component library

Axios - HTTP client

React Router - Navigation

AI Services
Azure Form Recognizer - Document analysis

Azure OpenAI - Language processing

Vector Embeddings - Semantic search

Installation & Setup
Prerequisites
Python 3.8+

Node.js 16+

MongoDB (for humana-api service)

Azure Account with Document Intelligence and OpenAI services

Backend Setup
Clone the repository

git clone https://github.com/vinaya-sakepuram/DocumentIntelligence-Latest.git
cd DocumentIntelligence-Latest/Latest

Copy
Install Python dependencies

pip install -r requirements.txt

Copy
Environment Configuration

Create .env files in both humana-api/ and searchable/ directories:

# Azure Document Intelligence
ENDPOINT=your_document_intelligence_endpoint
API_KEY=your_document_intelligence_api_key

# Azure Form Recognizer
AZURE_FORM_RECOGNIZER_ENDPOINT=your_form_recognizer_endpoint
AZURE_FORM_RECOGNIZER_KEY=your_form_recognizer_key

# Azure OpenAI
AZURE_OPENAI_KEY=your_openai_key
AZURE_OPENAI_API_VERSION=2023-12-01-preview
AZURE_OPENAI_ENDPOINT=your_openai_endpoint
AZURE_OPENAI_DEPLOYMENT_NAME=your_deployment_name
AZURE_OPENAI_EMBEDDING_DEPLOYMENT=text-embedding-ada-002

# Database (for humana-api)
MONGO_URI=mongodb://localhost:27017
MEDIA_ROOT=outputs

Copy
Start the services

Humana API Service:

cd humana-api
# Using the batch script (Windows)
manage_app.bat
# Or manually
uvicorn main:app --port 8009
# Runs on http://localhost:8009

Copy
Searchable PDF Service:

cd searchable
uvicorn app:app --port 8010
# Runs on http://localhost:8010

Copy
Frontend Setup
Navigate to UI directory

cd humana-ui/humana-ui

Copy
Install dependencies

npm install

Copy
Start development server

npm start
# Runs on http://localhost:3000

Copy
API Endpoints
Humana API Service (Port 8009)
Document Processing
POST /upload/ - Upload and process documents

GET /documents/ - List all processed documents

GET /documents/{doc_id} - Get specific document details

DELETE /documents/{doc_id} - Delete document

Analysis & Search
POST /analyze/{doc_id} - Analyze document content

POST /search/ - Vector-based document search

POST /chat - Chat with documents using AI

POST /insight - Get document insights

POST /reflect - Reflect on document analysis

Patient Management
GET /patients/ - List all patients

GET /patients/{patient_id}/documents - Get patient documents

ICD Code Validation
GET /icd/validate/{code} - Validate ICD-10 code

POST /icd/extract/{doc_id} - Extract ICD codes from medical documents

Health Check
GET /health - Check service health status

Searchable PDF Service (Port 8010)
PDF Processing
POST /process-pdf/ - Convert PDF to searchable format

GET /pdf-bytes/{folder_name} - Download processed PDF as bytes

GET /results-json/{folder_name} - Get processing results as JSON

GET /json-file/{folder_name} - Download results as JSON file

GET /list-results/ - List all processed documents

GET /download/{request_id} - Download processed PDF file

DELETE /delete-result/{folder_name} - Delete processed result

Usage Examples
Process a Document (Humana API)
import requests

# Upload document for processing
files = {'file': open('document.pdf', 'rb')}
response = requests.post('http://localhost:8009/upload/', files=files)
doc_id = response.json()['document_id']

# Analyze the document
analysis = requests.post(f'http://localhost:8009/analyze/{doc_id}')
print(analysis.json())

Copy
python
Create Searchable PDF
# Convert PDF to searchable format
files = {'file': open('document.pdf', 'rb')}
response = requests.post('http://localhost:8010/process-pdf/', files=files)
folder_name = response.json()['request_id']

# Download searchable PDF
pdf_response = requests.get(f'http://localhost:8010/pdf-bytes/{folder_name}')
with open('searchable_document.pdf', 'wb') as f:
    f.write(pdf_response.content)

Copy
python
Chat with Documents
# Chat with uploaded documents
chat_data = {
    "message": "What are the key findings in this medical report?",
    "document_ids": [doc_id]
}
response = requests.post('http://localhost:8009/chat', json=chat_data)
print(response.json()['response'])

Copy
python
Medical Document Features
ICD Code Extraction - Automatically identify and validate ICD-10 codes

Medical Entity Recognition - Extract medical terms, conditions, and procedures

Document Classification - Categorize medical documents by type

Compliance Validation - Ensure documents meet healthcare standards

AI-powered Analysis - Get insights and summaries from medical documents

Search Capabilities
Vector Search - Semantic similarity search across documents

Full-text Search - Traditional keyword-based search

Filtered Search - Search by document type, date, patient, etc.

Fuzzy Matching - Handle typos and variations in search terms

AI-powered Chat - Interactive document querying

Service Management
Windows Batch Scripts
The humana-api service includes a Windows batch script for easy management:

cd humana-api
manage_app.bat

Copy
Options:

Start Application (Port 8009)

Stop Application (Kill processes on Port 8009)

Check Port Status

Exit

Deployment
Docker Deployment (Recommended)
# Build and run with Docker Compose
docker-compose up --build

Copy
Manual Deployment
Set up Python environment on server

Configure environment variables

Install dependencies

Set up MongoDB database

Run services with process manager (PM2, systemd, etc.)

Set up reverse proxy (Nginx) for production

Contributing
Fork the repository

Create a feature branch (git checkout -b feature/amazing-feature)

Commit your changes (git commit -m 'Add amazing feature')

Push to the branch (git push origin feature/amazing-feature)

Open a Pull Request

License
This project is licensed under the MIT License - see the LICENSE file for details.

Support
For support and questions:

Create an issue in the GitHub repository

Contact:

Version History
v1.0.0 - Initial release with core document processing features

v1.1.0 - Added medical document analysis and ICD validation

v1.2.0 - Implemented vector search and improved UI
