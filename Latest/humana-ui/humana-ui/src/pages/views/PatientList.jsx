import React, { useEffect, useState } from 'react';
import { Box, Typography, Card, CardContent, Divider, Grid, Chip } from '@mui/joy';
import { getPatientsView } from '../../services/api';
import PersonIcon from '@mui/icons-material/Person';
import CakeIcon from '@mui/icons-material/Cake';
import DescriptionIcon from '@mui/icons-material/Description';
import { useNavigate } from 'react-router-dom';

export default function PatientList() {
    const [patients, setPatients] = useState([]);
    const navigate = useNavigate();

    useEffect(() => {
        getPatientsView().then(data => setPatients(data || [])).catch(console.error);
    }, []);

    const handlePatientClick = (p_id) => {
        // Validate patient ID before navigation
        if (!p_id || p_id === 'null' || p_id === 'undefined' || p_id.trim() === '') {
            console.error('Invalid patient ID:', p_id);
            return;
        }
        
        console.log('Navigating to patient:', p_id);
        
        // URL encode the patient ID to handle special characters
        const encodedPatientId = encodeURIComponent(p_id);
        const targetPath = `/results/patient/${encodedPatientId}`;
        console.log('Target path:', targetPath);
        
        navigate(targetPath);
    };

    return (
        <Box sx={{ p: 3 }}>
            <Box sx={{ mb: 4, pb: 2, borderBottom: '2px solid #dbeafe' }}>
                <Typography level="h2" sx={{ color: '#2563eb', fontWeight: 700, fontSize: '1.75rem', letterSpacing: '-0.5px' }}>Patients</Typography>
                <Typography level="body-sm" sx={{ color: '#64748b', mt: 0.5 }}>View all patient records and their documents</Typography>
            </Box>
            <Grid container spacing={2} sx={{ flexGrow: 1 }}>
                {patients.map((patient) => (
                    <Grid key={patient.patient_id} xs={12} sm={6} md={4} lg={3}>
                        <Card
                            variant="outlined"
                            onClick={() => patient.patient_id ? handlePatientClick(patient.patient_id) : null}
                            sx={{
                                cursor: patient.patient_id ? 'pointer' : 'default',
                                transition: 'all 0.2s',
                                bgcolor: '#ffffff',
                                border: '1px solid #bfdbfe',
                                borderRadius: 'lg',
                                opacity: patient.patient_id ? 1 : 0.7,
                                '&:hover': patient.patient_id ? { 
                                    boxShadow: '0 4px 12px rgba(59, 130, 246, 0.15)', 
                                    borderColor: '#93c5fd',
                                    bgcolor: '#eff6ff',
                                    transform: 'translateY(-2px)'
                                } : {}
                            }}
                        >
                            <Box sx={{ display: 'flex', gap: 2, alignItems: 'center', mb: 1 }}>
                                <Box sx={{ p: 1.5, borderRadius: '50%', bgcolor: '#dbeafe', color: '#2563eb', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                    <PersonIcon sx={{ fontSize: '1.5rem' }} />
                                </Box>
                                <Box sx={{ flex: 1 }}>
                                    <Typography level="title-md" sx={{ fontWeight: 600, color: '#1e293b' }}>
                                        {patient.name || 'Unknown Patient'}
                                    </Typography>
                                    {!patient.patient_id && (
                                        <Typography level="body-xs" sx={{ color: '#ef4444', fontStyle: 'italic' }}>
                                            No valid patient ID
                                        </Typography>
                                    )}
                                </Box>
                            </Box>
                            <Divider sx={{ my: 1.5 }} />
                            <CardContent sx={{ pt: 0 }}>
                                <Typography level="body-sm" startDecorator={<CakeIcon fontSize="small" sx={{ color: '#64748b' }} />} sx={{ color: '#475569', mb: 0.5 }}>
                                    DOB: {patient.dob || 'Unknown'}
                                </Typography>
                                <Typography level="body-sm" startDecorator={<DescriptionIcon fontSize="small" sx={{ color: '#64748b' }} />} sx={{ color: '#475569', mb: 1 }}>
                                    Documents: {patient.doc_count || 0}
                                </Typography>
                                <Box sx={{ mt: 1.5 }}>
                                    <Chip size="sm" variant="soft" color={patient.gender === 'Male' ? 'primary' : 'danger'} sx={{ fontWeight: 600 }}>
                                        {patient.gender || 'Unknown'}
                                    </Chip>
                                </Box>
                            </CardContent>
                        </Card>
                    </Grid>
                ))}
            </Grid>
            {patients.length === 0 && (
                <Box sx={{ mt: 6, textAlign: 'center', p: 5, bgcolor: '#ffffff', borderRadius: 'md', border: '2px dashed #bfdbfe' }}>
                    <PersonIcon sx={{ fontSize: 56, color: '#bfdbfe', mb: 1.5 }} />
                    <Typography level="body-md" sx={{ color: '#64748b', fontWeight: 500 }}>
                        No patients found
                    </Typography>
                </Box>
            )}
        </Box>
    );
}
