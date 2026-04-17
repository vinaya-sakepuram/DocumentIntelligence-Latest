import React, { useEffect, useState } from 'react';
import { Box, Typography, Card, CardContent, Grid, Chip } from '@mui/joy';
import { getUploadsView } from '../../services/api';
import CloudUploadIcon from '@mui/icons-material/CloudUpload';
import { useNavigate } from 'react-router-dom';

export default function UploadList() {
    const [uploads, setUploads] = useState([]);
    const navigate = useNavigate();

    useEffect(() => {
        getUploadsView().then(data => setUploads(data || [])).catch(console.error);
    }, []);

    const handleUploadClick = (u_id) => {
        navigate(`/results/upload/${u_id}`);
    };

    return (
        <Box sx={{ p: 3 }}>
            <Box sx={{ mb: 4, pb: 2, borderBottom: '2px solid #dbeafe' }}>
                <Typography level="h2" sx={{ color: '#2563eb', fontWeight: 700, fontSize: '1.75rem', letterSpacing: '-0.5px' }}>Upload History</Typography>
                <Typography level="body-sm" sx={{ color: '#64748b', mt: 0.5 }}>View and manage all your document uploads</Typography>
            </Box>
            <Grid container spacing={2}>
                {uploads.map((upload) => (
                    <Grid key={upload.upload_id} xs={12} md={6} lg={4}>
                        <Card
                            variant="outlined"
                            onClick={() => handleUploadClick(upload.upload_id)}
                            sx={{
                                cursor: 'pointer',
                                transition: 'all 0.2s',
                                bgcolor: '#ffffff',
                                border: '1px solid #bfdbfe',
                                borderRadius: 'lg',
                                '&:hover': { 
                                    boxShadow: '0 4px 12px rgba(59, 130, 246, 0.15)', 
                                    borderColor: '#93c5fd',
                                    bgcolor: '#eff6ff',
                                    transform: 'translateY(-2px)'
                                }
                            }}
                        >
                            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1 }}>
                                <Typography level="title-md" startDecorator={<CloudUploadIcon sx={{ color: '#3b82f6' }} />} sx={{ fontWeight: 600, color: '#1e293b' }}>
                                    {upload.upload_type || 'Upload'}
                                </Typography>
                                <Chip size="sm" variant="soft" color={
                                    upload.status === 'completed' ? 'success' : 
                                    upload.status === 'processing' ? 'warning' : 
                                    upload.status === 'partial' ? 'neutral' : 'danger'
                                } sx={{ 
                                    bgcolor: upload.status === 'completed' ? '#d1fae5' : 
                                            upload.status === 'processing' ? '#fef3c7' :
                                            upload.status === 'partial' ? '#f3f4f6' : undefined, 
                                    color: upload.status === 'completed' ? '#065f46' : 
                                           upload.status === 'processing' ? '#92400e' :
                                           upload.status === 'partial' ? '#374151' : undefined, 
                                    fontWeight: 600 
                                }}>
                                    {upload.status === 'processing' ? 'Processing' : 
                                     upload.status === 'partial' ? 'Partial' :
                                     upload.status === 'completed' ? 'Completed' : 
                                     upload.status === 'failed' ? 'Failed' : upload.status}
                                </Chip>
                            </Box>
                            <CardContent sx={{ pt: 0 }}>
                                <Typography level="h4" sx={{ color: '#1e293b', fontWeight: 600 }}>{upload.document_count} Documents</Typography>
                                <Typography level="body-xs" sx={{ color: '#64748b' }}>{upload.uploaded_ago || 'Just now'}</Typography>
                            </CardContent>
                        </Card>
                    </Grid>
                ))}
            </Grid>
            {uploads.length === 0 && (
                <Typography level="body-md" color="neutral" sx={{ mt: 4, textAlign: 'center' }}>
                    No uploads found.
                </Typography>
            )}
        </Box>
    );
}
