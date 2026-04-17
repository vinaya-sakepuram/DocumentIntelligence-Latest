import { Sheet, Table, Typography, IconButton, Box, Select, Option, Stack, FormControl, FormLabel, Button, Modal, ModalDialog, DialogTitle, DialogContent, DialogActions, Divider, Snackbar } from '@mui/joy';
import { getDocumentsView, deleteDocument } from '../../services/api';
import VisibilityIcon from '@mui/icons-material/Visibility';
import DeleteIcon from '@mui/icons-material/Delete';
import FilterAltIcon from '@mui/icons-material/FilterAlt';
import ClearIcon from '@mui/icons-material/Clear';
import WarningRoundedIcon from '@mui/icons-material/WarningRounded';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import ErrorIcon from '@mui/icons-material/Error';
import BarChartIcon from '@mui/icons-material/BarChart';
import { useParams, useNavigate, Link as RouterLink } from 'react-router-dom';
import { useState, useEffect, useMemo } from 'react';

export default function DocumentList() {
    const [documents, setDocuments] = useState([]);
    const [patientGroups, setPatientGroups] = useState({});
    const [patientFilter, setPatientFilter] = useState('All');
    const [typeFilter, setTypeFilter] = useState('All');
    const [deleteModalOpen, setDeleteModalOpen] = useState(false);
    const [selectedDoc, setSelectedDoc] = useState(null);
    const [isDeleting, setIsDeleting] = useState(false);
    const [snackbar, setSnackbar] = useState({ open: false, message: '', color: 'success' });
    const { patientId, uploadId } = useParams();
    const navigate = useNavigate();

    useEffect(() => {
        const params = {};
        if (patientId) {
            // Decode the patient ID from URL
            const decodedPatientId = decodeURIComponent(patientId);
            params.patient_id = decodedPatientId;
        }
        if (uploadId) params.upload_id = uploadId;

        getDocumentsView(params).then((data) => {
            // Handle new response format with patient_groups
            if (data && typeof data === 'object' && data.documents) {
                setDocuments(data.documents || []);
                setPatientGroups(data.patient_groups || {});
                
                // Check if this is an orphaned upload scenario
                if (uploadId && data.documents.length === 0 && data.message) {
                    console.warn('Upload exists but no documents found:', data.message);
                }
            } else {
                // Fallback for old format
                setDocuments(data || []);
                setPatientGroups({});
            }
        }).catch(err => {
            console.error('Error fetching documents:', err);
        });
    }, [patientId, uploadId]);

    // Get unique types for the dropdown
    const documentTypes = useMemo(() => {
        const types = new Set(documents.map(doc => doc.document_type || 'PDF'));
        return ['All', ...Array.from(types)];
    }, [documents]);

    // Get unique patient IDs for the dropdown
    const patientIds = useMemo(() => {
        const ids = new Set(documents.map(doc => doc.patient_id).filter(id => id && id !== 'N/A'));
        return ['All', ...Array.from(ids)];
    }, [documents]);

    // Filtered documents
    const filteredDocuments = useMemo(() => {
        return documents.filter(doc => {
            const matchesPatient = patientFilter === '' || patientFilter === 'All' ||
                (doc.patient_id === patientFilter);

            const matchesType = typeFilter === 'All' ||
                (doc.document_type || 'PDF') === typeFilter;

            return matchesPatient && matchesType;
        });
    }, [documents, patientFilter, typeFilter]);

    const handleClearFilters = () => {
        setPatientFilter('All');
        setTypeFilter('All');
        if (patientId || uploadId) {
            navigate('/results/documents');
        }
    };

    const handleDeleteClick = (doc) => {
        setSelectedDoc(doc);
        setDeleteModalOpen(true);
    };

    const handleConfirmDelete = async () => {
        if (!selectedDoc) return;
        setIsDeleting(true);
        try {
            await deleteDocument(selectedDoc.document_id);
            
            // Update local state to remove the deleted document
            setDocuments(prev => prev.filter(d => d.document_id !== selectedDoc.document_id));
            
            // Close modal and reset state
            setDeleteModalOpen(false);
            
            // Show success notification
            setSnackbar({
                open: true,
                message: `Document "${selectedDoc.document_name}" deleted successfully`,
                color: 'success'
            });
            
            setSelectedDoc(null);
        } catch (err) {
            console.error("Failed to delete document:", err);
            
            const errorMessage = err.response?.data?.detail || err.message || "Failed to delete document. Please try again.";
            
            // Show error notification
            setSnackbar({
                open: true,
                message: `Error: ${errorMessage}`,
                color: 'danger'
            });
        } finally {
            setIsDeleting(false);
        }
    };

    return (
        <Box sx={{ p: 4, display: 'flex', flexDirection: 'column', gap: 3 }}>
            {/* Filter Bar */}
            <Sheet
                variant="soft"
                sx={{
                    p: 2,
                    borderRadius: 'md',
                    display: 'flex',
                    flexWrap: 'wrap',
                    gap: 2,
                    alignItems: 'center',
                    bgcolor: 'background.level1',
                    position: 'sticky',
                    top: 0,
                    zIndex: 100
                }}
            >
                <FormControl size="sm" sx={{ minWidth: '200px' }}>
                    <FormLabel>Patient ID</FormLabel>
                    <Select
                        placeholder="Select Patient"
                        value={patientFilter || 'All'}
                        onChange={(_, newValue) => setPatientFilter(newValue)}
                        startDecorator={<FilterAltIcon />}
                    >
                        {patientIds.map(id => (
                            <Option key={id} value={id}>{id}</Option>
                        ))}
                    </Select>
                </FormControl>

                <FormControl size="sm" sx={{ minWidth: '180px' }}>
                    <FormLabel>Document Type</FormLabel>
                    <Select
                        value={typeFilter}
                        onChange={(_, newValue) => setTypeFilter(newValue)}
                    >
                        {documentTypes.map(type => (
                            <Option key={type} value={type}>{type}</Option>
                        ))}
                    </Select>
                </FormControl>

                <Box sx={{ ml: 'auto', display: 'flex', alignItems: 'center', gap: 1 }}>
                    {(patientId || uploadId || patientFilter || typeFilter !== 'All') && (
                        <Button
                            size="sm"
                            variant="soft"
                            color="danger"
                            startDecorator={<ClearIcon />}
                            onClick={handleClearFilters}
                        >
                            Clear All Filters
                        </Button>
                    )}
                </Box>
            </Sheet>

            <Sheet variant="outlined" sx={{ 
                borderRadius: 'lg', 
                overflow: 'auto',
                maxHeight: 'calc(100vh - 250px)',
                boxShadow: '0 2px 8px rgba(0,0,0,0.08)', 
                border: '1px solid #e0e7ff'
            }}>
                <Table hoverRow stickyHeader sx={{ 
                    '--TableCell-paddingX': '14px', 
                    '--TableCell-paddingY': '16px',
                    '& tbody tr:hover': {
                        bgcolor: '#e0f2fe',
                        transition: 'background-color 0.2s ease'
                    }
                }}>
                    <thead>
                        <tr>
                            <th style={{ width: '22%', textAlign: 'left', backgroundColor: '#dbeafe', fontWeight: 600, color: '#1e40af', borderBottom: '2px solid #93c5fd', padding: '14px' }}>Document Name</th>
                            <th style={{ width: '10%', textAlign: 'left', backgroundColor: '#dbeafe', fontWeight: 600, color: '#1e40af', borderBottom: '2px solid #93c5fd', padding: '14px' }}>Patient ID</th>
                            <th style={{ width: '14%', textAlign: 'left', backgroundColor: '#dbeafe', fontWeight: 600, color: '#1e40af', borderBottom: '2px solid #93c5fd', padding: '14px' }}>Type</th>
                            <th style={{ width: '10%', textAlign: 'center', backgroundColor: '#dbeafe', fontWeight: 600, color: '#1e40af', borderBottom: '2px solid #93c5fd', padding: '14px' }}>Healthcare</th>
                            <th style={{ width: '12%', textAlign: 'left', backgroundColor: '#dbeafe', fontWeight: 600, color: '#1e40af', borderBottom: '2px solid #93c5fd', padding: '14px' }}>Status</th>
                            <th style={{ width: '10%', textAlign: 'center', backgroundColor: '#dbeafe', fontWeight: 600, color: '#1e40af', borderBottom: '2px solid #93c5fd', padding: '14px' }}>Actions</th>
                        </tr>
                    </thead>
                    <tbody>
                        {(() => {
                            // Group documents by patient_id for rendering
                            const grouped = {};
                            const noPatient = [];
                            
                            filteredDocuments.forEach(doc => {
                                if (doc.patient_id && doc.patient_id !== 'N/A') {
                                    if (!grouped[doc.patient_id]) grouped[doc.patient_id] = [];
                                    grouped[doc.patient_id].push(doc);
                                } else {
                                    noPatient.push(doc);
                                }
                            });
                            
                            const rows = [];
                            
                            // Render grouped documents with combined chart rows
                            Object.entries(grouped).forEach(([pId, docs]) => {
                                // Render individual documents
                                docs.forEach(doc => {
                                    rows.push(
                                        <tr key={doc.document_id}>
                                            <td>
                                                <Typography level="title-sm">
                                                    {doc.document_name}
                                                </Typography>
                                                <Typography level="body-xs" color="neutral">
                                                    ID: {doc.document_id.substring(0, 8)}...
                                                </Typography>
                                            </td>
                                            <td style={{ verticalAlign: 'middle' }}>
                                                <Typography level="body-sm">{doc.patient_id || 'N/A'}</Typography>
                                            </td>
                                            <td style={{ verticalAlign: 'middle' }}>
                                                <Typography level="body-sm" sx={{ textTransform: 'capitalize' }}>
                                                    {doc.document_type || 'PDF'}
                                                </Typography>
                                            </td>
                                            <td style={{ textAlign: 'center' }}>
                                                <Typography
                                                    level="body-xs"
                                                    sx={{
                                                        px: 1,
                                                        py: 0.5,
                                                        borderRadius: 'xs',
                                                        bgcolor: doc.is_healthcare ? 'success.200' : 'danger.200',
                                                        color: doc.is_healthcare ? 'success.700' : 'danger.700',
                                                        display: 'inline-block',
                                                        minWidth: '32px',
                                                        textAlign: 'center'
                                                    }}
                                                >
                                                    {doc.is_healthcare ? 'Yes' : 'No'}
                                                </Typography>
                                            </td>
                                            <td style={{ verticalAlign: 'middle' }}>
                                                {doc.searchable_ready && doc.chat_available ? (
                                                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                                                        <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: 'success.500' }} />
                                                        <Typography level="body-xs" color="success">Ready</Typography>
                                                    </Box>
                                                ) : (
                                                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                                                        <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: 'warning.500' }} />
                                                        <Typography level="body-xs" color="warning">Processing</Typography>
                                                    </Box>
                                                )}
                                            </td>
                                            <td style={{ textAlign: 'center' }}>
                                                <Stack direction="row" spacing={1} justifyContent="center">
                                                    <IconButton
                                                        component={RouterLink}
                                                        to={patientId ? `/results/patient/${patientId}/documents/${doc.document_id}?view=searchable` : uploadId ? `/results/upload/${uploadId}/documents/${doc.document_id}?view=searchable` : `/results/documents/${doc.document_id}?view=searchable`}
                                                        size="sm"
                                                        variant="soft"
                                                        color="primary"
                                                    >
                                                        <VisibilityIcon />
                                                    </IconButton>
                                                    <IconButton
                                                        size="sm"
                                                        variant="soft"
                                                        color="danger"
                                                        onClick={() => handleDeleteClick(doc)}
                                                    >
                                                        <DeleteIcon />
                                                    </IconButton>
                                                </Stack>
                                            </td>
                                        </tr>
                                    );
                                });
                                
                                // Add combined chart row if patient has 2+ documents WITH DIFFERENT TYPES
                                // BUT ONLY when accessed from upload history (uploadId is present)
                                const patientGroup = patientGroups[pId];
                                
                                // Get unique document types for this patient
                                const uniqueDocTypes = [...new Set(docs.map(d => d.document_type))];
                                
                                // Show combined chart ONLY if:
                                // 1. We're in upload history view (uploadId exists)
                                // 2. Patient has 2+ documents 
                                // 3. Patient has 2+ different document types
                                const shouldShowCombinedChart = uploadId && docs.length >= 2 && uniqueDocTypes.length >= 2;
                                
                                if (shouldShowCombinedChart) {
                                    const docCount = patientGroup?.document_count || docs.length;
                                    const docTypes = patientGroup?.document_types || uniqueDocTypes;
                                    const firstDocUploadId = docs[0]?.upload_id || uploadId || 'default';
                                    
                                    rows.push(
                                        <tr key={`combined-${pId}`} style={{ backgroundColor: '#f0f4f8' }}>
                                            <td>
                                                <Typography level="title-sm" startDecorator={<BarChartIcon />}>
                                                    Combined Chart
                                                </Typography>
                                                <Typography level="body-xs" color="neutral">
                                                    Patient {pId} - {docCount} Documents
                                                </Typography>
                                            </td>
                                            <td style={{ verticalAlign: 'middle' }}>
                                                <Typography level="body-sm">{pId}</Typography>
                                            </td>
                                            <td style={{ verticalAlign: 'middle' }}>
                                                <Typography level="body-xs" color="neutral">
                                                    {docTypes.join(', ')}
                                                </Typography>
                                            </td>
                                            <td style={{ textAlign: 'center' }}>
                                                <Typography
                                                    level="body-xs"
                                                    sx={{
                                                        px: 1,
                                                        py: 0.5,
                                                        borderRadius: 'xs',
                                                        bgcolor: 'success.200',
                                                        color: 'success.700',
                                                        display: 'inline-block',
                                                        minWidth: '32px',
                                                        textAlign: 'center'
                                                    }}
                                                >
                                                    Yes
                                                </Typography>
                                            </td>
                                            <td style={{ verticalAlign: 'middle' }}>
                                                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                                                    <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: 'success.500' }} />
                                                    <Typography level="body-xs" color="success">Ready</Typography>
                                                </Box>
                                            </td>
                                            <td style={{ textAlign: 'center' }}>
                                                <IconButton
                                                    component={RouterLink}
                                                    to={uploadId ? `/results/upload/${uploadId}/combined/${pId}?view=chart` : `/results/combined/${pId}/${firstDocUploadId}?view=chart`}
                                                    size="sm"
                                                    variant="solid"
                                                    color="primary"
                                                >
                                                    <BarChartIcon />
                                                </IconButton>
                                            </td>
                                        </tr>
                                    );
                                }
                            });
                            
                            // Render documents without patient_id
                            noPatient.forEach(doc => {
                                rows.push(
                                    <tr key={doc.document_id}>
                                        <td>
                                            <Typography level="title-sm">
                                                {doc.document_name}
                                            </Typography>
                                            <Typography level="body-xs" color="neutral">
                                                ID: {doc.document_id.substring(0, 8)}...
                                            </Typography>
                                        </td>
                                        <td style={{ verticalAlign: 'middle' }}>
                                            <Typography level="body-sm">N/A</Typography>
                                        </td>
                                        <td style={{ verticalAlign: 'middle' }}>
                                            <Typography level="body-sm" sx={{ textTransform: 'capitalize' }}>
                                                {doc.document_type || 'PDF'}
                                            </Typography>
                                        </td>
                                        <td style={{ textAlign: 'center' }}>
                                            <Typography
                                                level="body-xs"
                                                sx={{
                                                    px: 1,
                                                    py: 0.5,
                                                    borderRadius: 'xs',
                                                    bgcolor: doc.is_healthcare ? 'success.200' : 'danger.200',
                                                    color: doc.is_healthcare ? 'success.700' : 'danger.700',
                                                    display: 'inline-block',
                                                    minWidth: '32px',
                                                    textAlign: 'center'
                                                }}
                                            >
                                                {doc.is_healthcare ? 'Yes' : 'No'}
                                            </Typography>
                                        </td>
                                        <td style={{ verticalAlign: 'middle' }}>
                                            {doc.searchable_ready && doc.chat_available ? (
                                                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                                                    <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: 'success.500' }} />
                                                    <Typography level="body-xs" color="success">Ready</Typography>
                                                </Box>
                                            ) : (
                                                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                                                    <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: 'warning.500' }} />
                                                    <Typography level="body-xs" color="warning">Processing</Typography>
                                                </Box>
                                            )}
                                        </td>
                                        <td style={{ textAlign: 'center' }}>
                                            <Stack direction="row" spacing={1} justifyContent="center">
                                                <IconButton
                                                    component={RouterLink}
                                                    to={patientId ? `/results/patient/${patientId}/documents/${doc.document_id}?view=searchable` : uploadId ? `/results/upload/${uploadId}/documents/${doc.document_id}?view=searchable` : `/results/documents/${doc.document_id}?view=searchable`}
                                                    size="sm"
                                                    variant="soft"
                                                    color="primary"
                                                >
                                                    <VisibilityIcon />
                                                </IconButton>
                                                <IconButton
                                                    size="sm"
                                                    variant="soft"
                                                    color="danger"
                                                    onClick={() => handleDeleteClick(doc)}
                                                >
                                                    <DeleteIcon />
                                                </IconButton>
                                            </Stack>
                                        </td>
                                    </tr>
                                );
                            });
                            
                            return rows;
                        })()}
                        {filteredDocuments.length === 0 && (
                            <tr>
                                <td colSpan={6} style={{ textAlign: 'center', padding: '4rem' }}>
                                    <Typography level="body-md" color="neutral">
                                        {uploadId 
                                            ? `No documents found for upload ${uploadId}. This upload may be processing, failed, or the documents may have been deleted.`
                                            : patientId 
                                                ? `No documents found for patient ${patientId}.`
                                                : "No documents match your filters."
                                        }
                                    </Typography>
                                    <Button
                                        variant="plain"
                                        size="sm"
                                        onClick={handleClearFilters}
                                        sx={{ mt: 1 }}
                                    >
                                        {uploadId || patientId ? 'View All Documents' : 'Reset Filters'}
                                    </Button>
                                </td>
                            </tr>
                        )}
                    </tbody>
                </Table>
            </Sheet>

            {/* Delete Confirmation Modal */}
            <Modal open={deleteModalOpen} onClose={() => !isDeleting && setDeleteModalOpen(false)}>
                <ModalDialog variant="outlined" role="alertdialog">
                    <DialogTitle>
                        <WarningRoundedIcon color="danger" />
                        Delete Document?
                    </DialogTitle>
                    <Divider />
                    <DialogContent>
                        Are you sure you want to delete <b>{selectedDoc?.document_name}</b>?
                        This action will also remove all associated chunks and analysis data.
                        {selectedDoc?.patient_id && (
                            <Typography level="body-xs" color="danger" sx={{ mt: 1 }}>
                                Note: If this is the only document for Patient {selectedDoc.patient_id}, the patient record will also be removed.
                            </Typography>
                        )}
                    </DialogContent>
                    <DialogActions>
                        <Button
                            variant="solid"
                            color="danger"
                            onClick={handleConfirmDelete}
                            loading={isDeleting}
                        >
                            Delete Permanently
                        </Button>
                        <Button
                            variant="plain"
                            color="neutral"
                            onClick={() => setDeleteModalOpen(false)}
                            disabled={isDeleting}
                        >
                            Cancel
                        </Button>
                    </DialogActions>
                </ModalDialog>
            </Modal>

            {/* Success/Error Snackbar */}
            <Snackbar
                open={snackbar.open}
                autoHideDuration={4000}
                onClose={() => setSnackbar({ ...snackbar, open: false })}
                color={snackbar.color}
                variant="soft"
                startDecorator={snackbar.color === 'success' ? <CheckCircleIcon /> : <ErrorIcon />}
                anchorOrigin={{ vertical: 'top', horizontal: 'center' }}
            >
                {snackbar.message}
            </Snackbar>
        </Box>
    );
}
