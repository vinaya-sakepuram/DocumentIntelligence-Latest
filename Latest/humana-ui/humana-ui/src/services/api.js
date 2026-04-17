import axios from 'axios';

const API_BASE_URL = 'http://localhost:8009'; // Adjust if backend port differs

export const getDownloadUrl = (documentId, type) => {
    return `${API_BASE_URL}/documents/${documentId}/download?type=${type}`;
};

const api = axios.create({
    baseURL: API_BASE_URL,
    headers: {
        'Content-Type': 'application/json',
    },
});

export const uploadDocuments = async (files) => {
    const formData = new FormData();
    files.forEach((file) => {
        formData.append('files', file);
    });
    formData.append('upload_type', 'multi');

    // Using the /process/unified_multi endpoint for upload & process
    const response = await api.post('/process/unified_multi', formData, {
        headers: {
            'Content-Type': 'multipart/form-data',
        },
    });
    return response.data;
};

export const chatWithDocument = async (query, fileId) => {
    const response = await api.post('/chat', { query, file_id: fileId });
    return response.data;
};

export const getInsight = async (fileId) => {
    const params = fileId ? { file_id: fileId } : {};
    const response = await api.get('/insight', { params });
    return response.data;
};

export const getReflection = async (fileId) => {
    const params = fileId ? { file_id: fileId } : {};
    const response = await api.get('/reflect', { params });
    return response.data;
};

export const getSearchResults = async () => {
    const response = await api.get('/search/results');
    return response.data;
};

// Fetch full analysis for a specific document
export const getDocumentAnalysis = async (fileId) => {
    // Backend: GET /get-analysis?file_id=...
    const response = await api.get('/get-analysis', { params: { file_id: fileId } });
    return response.data;
};

// Views
export const getUploadsView = async () => {
    const response = await api.get('/views/uploads');
    return response.data;
};

export const getPatientsView = async () => {
    const response = await api.get('/views/patients');
    return response.data;
};

export const getDocumentsView = async (params = {}) => {
    const response = await api.get('/views/documents', { params });
    return response.data;
};

export const getDocumentChunks = async (fileId) => {
    const response = await api.get(`/chunks/${fileId}`);
    return response.data;
};

export const getCombinedChartData = async (patientId, uploadId = null) => {
    const params = uploadId ? { upload_id: uploadId } : {};
    const response = await api.get(`/analysis/combined/${patientId}`, { params });
    return response.data;
};

export const deleteDocument = async (documentId) => {
    const response = await api.delete(`/documents/${documentId}`);
    return response.data;
};

export const checkDuplicates = async (fileHash) => {
    const response = await api.get(`/documents/duplicates/${fileHash}`);
    return response.data;
};

export const getDocumentsByUpload = async (uploadId) => {
    const response = await api.get(`/views/documents?upload_id=${uploadId}`);
    return response.data;
};



export default api;
