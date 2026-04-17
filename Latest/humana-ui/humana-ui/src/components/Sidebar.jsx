import React, { useEffect, useState } from 'react';
import { Sheet, List, ListItem, ListItemButton, ListItemDecorator, ListItemContent, Typography, Box, IconButton, Tooltip, Select, Option, Divider } from '@mui/joy';
import { Link as RouterLink, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import HomeIcon from '@mui/icons-material/Home';
import DashboardIcon from '@mui/icons-material/Dashboard';
import FolderIcon from '@mui/icons-material/Folder';
import PersonIcon from '@mui/icons-material/Person';
import CloudUploadIcon from '@mui/icons-material/CloudUpload';
import KeyboardDoubleArrowLeftIcon from '@mui/icons-material/KeyboardDoubleArrowLeft';
import KeyboardDoubleArrowRightIcon from '@mui/icons-material/KeyboardDoubleArrowRight';
import AnalyticsIcon from '@mui/icons-material/Analytics';
import InsightsIcon from '@mui/icons-material/Insights';
import DonutSmallIcon from '@mui/icons-material/DonutSmall';
import ChatIcon from '@mui/icons-material/Chat';
import FindInPageIcon from '@mui/icons-material/FindInPage';
import { getDocumentsView } from '../services/api';
import KeyboardBackspaceIcon from '@mui/icons-material/KeyboardBackspace';

import KaniniLogo from '../assets/kanini logo.png';

export default function Sidebar({ collapsed, onToggle }) {
    const location = useLocation();
    const navigate = useNavigate();
    const [searchParams] = useSearchParams();
    // Derived state
    const isResults = location.pathname.startsWith('/results');

    // Pattern matches:
    // /results/documents/:id
    // /results/patient/:patientId/documents/:id
    // /results/upload/:uploadId/documents/:id
    const docDetailMatch = location.pathname.match(/\/results\/patient\/.+\/documents\/(.+)/)
        || location.pathname.match(/\/results\/upload\/.+\/documents\/(.+)/)
        || location.pathname.match(/\/results\/documents\/(.+)/);

    const isDocumentDetail = !!docDetailMatch;
    const currentDocId = docDetailMatch ? docDetailMatch[1] : null;
    const currentView = searchParams.get('view') || 'analysis';

    // Context from URL
    const patientMatch = location.pathname.match(/\/results\/patient\/([^/]+)/);
    const uploadMatch = location.pathname.match(/\/results\/upload\/([^/]+)/);
    const patientId = patientMatch ? (patientMatch[1] === 'documents' ? null : patientMatch[1]) : null;
    const uploadId = uploadMatch ? (uploadMatch[1] === 'documents' ? null : uploadMatch[1]) : null;

    const [documents, setDocuments] = useState([]);

    useEffect(() => {
        if (isDocumentDetail) {
            const params = {};
            if (patientId) params.patient_id = patientId;
            if (uploadId) params.upload_id = uploadId;

            getDocumentsView(params)
                .then(data => {
                    // Ensure data is always an array
                    if (Array.isArray(data)) {
                        setDocuments(data);
                    } else if (data && Array.isArray(data.documents)) {
                        setDocuments(data.documents);
                    } else {
                        setDocuments([]);
                    }
                })
                .catch(error => {
                    console.error('Error fetching documents:', error);
                    setDocuments([]); // Ensure documents is always an array on error
                });
        }
    }, [isDocumentDetail, patientId, uploadId]);

    // Helper to center items when collapsed
    const itemSx = {
        justifyContent: collapsed ? 'center' : 'initial',
        ...(collapsed && { pr: 0, '& .MuiListItemDecorator-root': { mr: 0 } }) // Remove padding/margin for purely centered icon
    };

    const handleDocChange = (e, newValue) => {
        if (newValue && newValue !== currentDocId) {
            let path = '';
            if (patientId) {
                path = `/results/patient/${patientId}/documents/${newValue}`;
            } else if (uploadId) {
                path = `/results/upload/${uploadId}/documents/${newValue}`;
            } else {
                path = `/results/documents/${newValue}`;
            }
            navigate(`${path}?view=analysis`);
        }
    };

    return (
        <Sheet
            component="nav"
            sx={{
                width: collapsed ? 64 : 250,
                height: '100vh',
                borderRight: '1px solid',
                borderColor: 'divider',
                display: 'flex',
                flexDirection: 'column',
                p: 2,
                bgcolor: 'background.surface',
                transition: 'width 0.3s ease',
                overflowX: 'hidden',
            }}
        >
            <Box sx={{ mb: 3, display: 'flex', alignItems: 'center', gap: 1, justifyContent: collapsed ? 'center' : 'flex-start' }}>
                <Box sx={{ flexShrink: 0, width: 40, height: 40, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <img src={KaniniLogo} alt="Kanini Logo" style={{ width: '100%', height: 'auto', objectFit: 'contain' }} />
                </Box>
                {!collapsed && (
                    <Typography level="title-lg" noWrap sx={{ opacity: collapsed ? 0 : 1, transition: 'opacity 0.2s', fontWeight: 'bold' }}>
                        SearchMyPDF
                    </Typography>
                )}
            </Box>

            {isDocumentDetail ? (
                <List size="sm" sx={{ '--ListItem-radius': '8px', '--List-gap': '4px' }}>
                    <ListItem>
                        <ListItemButton
                            component={RouterLink}
                            to={patientId ? `/results/patient/${patientId}` : uploadId ? `/results/upload/${uploadId}` : "/results/documents"}
                            sx={itemSx}
                            color='danger'
                            variant='soft'
                        >
                            <Tooltip title="Back to List" placement="right" arrow disableHoverListener={!collapsed}>
                                <ListItemDecorator><KeyboardBackspaceIcon /></ListItemDecorator>
                            </Tooltip>
                            {!collapsed && <ListItemContent>Back to List</ListItemContent>}
                        </ListItemButton>
                    </ListItem>

                    {!collapsed && (
                        <Box sx={{ my: 2 }}>
                            <Typography level="body-xs" fontWeight="lg" textTransform="uppercase" color="neutral" sx={{ mb: 1 }}>
                                Active Document
                            </Typography>
                            <Select
                                value={currentDocId}
                                onChange={handleDocChange}
                                size="sm"
                                sx={{ width: '100%' }}
                            >
                                {Array.isArray(documents) && documents.map(doc => (
                                    <Option key={doc.document_id} value={doc.document_id}>{doc.document_name}</Option>
                                ))}
                                {(!Array.isArray(documents) || documents.length === 0) && <Option value={currentDocId} disabled>{currentDocId}</Option>}
                            </Select>
                        </Box>
                    )}

                    {!collapsed && <Divider sx={{ my: 1 }} />}

                    {/* View Tabs */}

                    <ListItem>
                        <ListItemButton
                            component={RouterLink}
                            to={`/results/documents/${currentDocId}?view=searchable`}
                            selected={currentView === 'searchable'}
                            sx={itemSx}
                        >
                            <Tooltip title="Searchable PDF" placement="right" arrow disableHoverListener={!collapsed}>
                                <ListItemDecorator><FindInPageIcon /></ListItemDecorator>
                            </Tooltip>
                            {!collapsed && <ListItemContent>Searchable PDF</ListItemContent>}
                        </ListItemButton>
                    </ListItem>
                    <ListItem>
                        <ListItemButton
                            component={RouterLink}
                            to={`/results/documents/${currentDocId}?view=analysis`}
                            selected={currentView === 'analysis'}
                            sx={itemSx}
                        >
                            <Tooltip title="Analysis" placement="right" arrow disableHoverListener={!collapsed}>
                                <ListItemDecorator><AnalyticsIcon /></ListItemDecorator>
                            </Tooltip>
                            {!collapsed && <ListItemContent>Analysis</ListItemContent>}
                        </ListItemButton>
                    </ListItem>
                    <ListItem>
                        <ListItemButton
                            component={RouterLink}
                            to={`/results/documents/${currentDocId}?view=insights`}
                            selected={currentView === 'insights'}
                            sx={itemSx}
                        >
                            <Tooltip title="Insights" placement="right" arrow disableHoverListener={!collapsed}>
                                <ListItemDecorator><InsightsIcon /></ListItemDecorator>
                            </Tooltip>
                            {!collapsed && <ListItemContent>Insights</ListItemContent>}
                        </ListItemButton>
                    </ListItem>
                    <ListItem>
                        <ListItemButton
                            component={RouterLink}
                            to={`/results/documents/${currentDocId}?view=chart`}
                            selected={currentView === 'chart'}
                            sx={itemSx}
                        >
                            <Tooltip title="Chart" placement="right" arrow disableHoverListener={!collapsed}>
                                <ListItemDecorator><DonutSmallIcon /></ListItemDecorator>
                            </Tooltip>
                            {!collapsed && <ListItemContent>Chart</ListItemContent>}
                        </ListItemButton>
                    </ListItem>
                    <ListItem>
                        <ListItemButton
                            component={RouterLink}
                            to={`/results/documents/${currentDocId}?view=chat`}
                            selected={currentView === 'chat'}
                            sx={itemSx}
                        >
                            <Tooltip title="Chat" placement="right" arrow disableHoverListener={!collapsed}>
                                <ListItemDecorator><ChatIcon /></ListItemDecorator>
                            </Tooltip>
                            {!collapsed && <ListItemContent>Chat</ListItemContent>}
                        </ListItemButton>
                    </ListItem>

                </List>
            ) : (
                <List size="sm" sx={{ '--ListItem-radius': '8px', '--List-gap': '4px' }}>
                    <ListItem>
                        <ListItemButton
                            component={RouterLink}
                            to="/"
                            selected={location.pathname === '/'}
                            sx={{
                                ...itemSx,
                                '&:hover': { bgcolor: 'primary.100' },
                                '&.Mui-selected': { bgcolor: 'primary.softBg', color: 'primary.500' }
                            }}
                        >
                            <Tooltip title="Home" placement="right" arrow disableHoverListener={!collapsed}>
                                <ListItemDecorator sx={{ color: 'primary.500' }}><HomeIcon /></ListItemDecorator>
                            </Tooltip>
                            {!collapsed && <ListItemContent>Home</ListItemContent>}
                        </ListItemButton>
                    </ListItem>

                    <ListItem nested>
                        <ListItemButton
                            component={RouterLink}
                            to="/results"
                            selected={isResults && !isDocumentDetail}
                            sx={{
                                ...itemSx,
                                '&:hover': { bgcolor: 'success.100' },
                                '&.Mui-selected': { bgcolor: 'success.softBg', color: 'success.600' }
                            }}
                        >
                            <Tooltip title="Results Dashboard" placement="right" arrow disableHoverListener={!collapsed}>
                                <ListItemDecorator sx={{ color: 'success.600' }}><DashboardIcon /></ListItemDecorator>
                            </Tooltip>
                            {!collapsed && <ListItemContent>Results</ListItemContent>}
                        </ListItemButton>

                        {isResults && !collapsed && (
                            <List sx={{ '--List-item-paddingLeft': '2rem', marginLeft: '3%' }}>
                                <ListItem>
                                    <ListItemButton 
                                        component={RouterLink} 
                                        to="/results/documents" 
                                        selected={location.pathname.includes('/documents')}
                                        sx={{
                                            '&:hover': { bgcolor: 'warning.100' },
                                            '&.Mui-selected': { bgcolor: 'warning.softBg', color: 'warning.600' }
                                        }}
                                    >
                                        <ListItemDecorator sx={{ color: 'warning.600' }}><FolderIcon /></ListItemDecorator>
                                        <ListItemContent>Documents</ListItemContent>
                                    </ListItemButton>
                                </ListItem>
                                <ListItem>
                                    <ListItemButton 
                                        component={RouterLink} 
                                        to="/results/patients" 
                                        selected={location.pathname.includes('/patients')}
                                        sx={{
                                            '&:hover': { bgcolor: 'info.100' },
                                            '&.Mui-selected': { bgcolor: 'info.softBg', color: 'info.600' }
                                        }}
                                    >
                                        <ListItemDecorator sx={{ color: 'info.600' }}><PersonIcon /></ListItemDecorator>
                                        <ListItemContent>Patients</ListItemContent>
                                    </ListItemButton>
                                </ListItem>
                                <ListItem>
                                    <ListItemButton 
                                        component={RouterLink} 
                                        to="/results/uploads" 
                                        selected={location.pathname.includes('/uploads')}
                                        sx={{
                                            '&:hover': { bgcolor: 'danger.100' },
                                            '&.Mui-selected': { bgcolor: 'danger.softBg', color: 'danger.600' }
                                        }}
                                    >
                                        <ListItemDecorator sx={{ color: 'danger.600' }}><CloudUploadIcon /></ListItemDecorator>
                                        <ListItemContent>Uploads</ListItemContent>
                                    </ListItemButton>
                                </ListItem>
                            </List>
                        )}
                    </ListItem>
                </List>
            )}

            <Box sx={{ mt: 'auto', display: 'flex', justifyContent: collapsed ? 'center' : 'flex-end' }}>
                <IconButton onClick={onToggle} variant="plain" color="neutral">
                    {collapsed ? <KeyboardDoubleArrowRightIcon /> : <KeyboardDoubleArrowLeftIcon />}
                </IconButton>
            </Box>
        </Sheet>
    );
}
