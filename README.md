**Document Intelligence - Latest**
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

Modern React UI interface

Project Structure
Latest/
├── humana-api/              # Main FastAPI backend service
│   ├── api/                 # API route handlers
│   ├── core/                # Core configuration and database
│   ├── models/              # Data models and schemas
│   ├── services/            # Business logic services
│   ├── utils/               # Utility functions and helpers
│   └── main.py              # FastAPI application entry point
├── humana-ui/               # React frontend application
│   └── humana-ui/
│       ├── src/             # React source code
│       ├── public/          # Static assets
│       └── package.json     # Node.js dependencies
├── searchable/              # Searchable PDF service
│   ├── app.py               # FastAPI app for PDF processing
│   ├── utils.py             # PDF processing utilities
│   └── output/              # Generated PDF outputs
└── requirements.txt         # Python dependencies

Copy
Technology Stack
Backend
FastAPI - Modern Python web framework

Azure Document Intelligence - OCR and document analysis

Azure OpenAI - AI-powered text processing

PyMuPDF (fitz) - PDF manipulation

FAISS - Vector similarity search

SQLite - Database storage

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

Copy
Start the services

Humana API Service:

cd humana-api
python main.py
# Runs on http://localhost:8000

Copy
Searchable PDF Service:

cd searchable
python app.py
# Runs on http://localhost:8001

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
Humana API Service (Port 8000)
Document Processing
POST /upload/ - Upload and process documents

GET /documents/ - List all processed documents

GET /documents/{doc_id} - Get specific document details

DELETE /documents/{doc_id} - Delete document

Analysis & Search
POST /analyze/{doc_id} - Analyze document content

POST /search/ - Vector-based document search

GET /icd-codes/{doc_id} - Extract ICD codes from medical documents

Patient Management
GET /patients/ - List all patients

GET /patients/{patient_id}/documents - Get patient documents

Searchable PDF Service (Port 8001)
PDF Processing
POST /process-pdf/ - Convert PDF to searchable format

GET /pdf-bytes/{folder_name} - Download processed PDF

GET /results-json/{folder_name} - Get processing results

GET /list-results/ - List all processed documents

DELETE /delete-result/{folder_name} - Delete processed result

Usage Examples
Process a Document
import requests

# Upload document for processing
files = {'file': open('document.pdf', 'rb')}
response = requests.post('http://localhost:8000/upload/', files=files)
doc_id = response.json()['document_id']

# Analyze the document
analysis = requests.post(f'http://localhost:8000/analyze/{doc_id}')
print(analysis.json())

Copy
python
Create Searchable PDF
# Convert PDF to searchable format
files = {'file': open('document.pdf', 'rb')}
response = requests.post('http://localhost:8001/process-pdf/', files=files)
folder_name = response.json()['request_id']

# Download searchable PDF
pdf_response = requests.get(f'http://localhost:8001/pdf-bytes/{folder_name}')
with open('searchable_document.pdf', 'wb') as f:
    f.write(pdf_response.content)

Copy
python
Medical Document Features
ICD Code Extraction - Automatically identify and validate ICD-10 codes

Medical Entity Recognition - Extract medical terms, conditions, and procedures

Document Classification - Categorize medical documents by type

Compliance Validation - Ensure documents meet healthcare standards

Search Capabilities
Vector Search - Semantic similarity search across documents

Full-text Search - Traditional keyword-based search

Filtered Search - Search by document type, date, patient, etc.

Fuzzy Matching - Handle typos and variations in search terms

Deployment
Docker Deployment (Recommended)
# Build and run with Docker Compose
docker-compose up --build

Copy
Manual Deployment
Set up Python environment on server

Configure environment variables

Install dependencies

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
