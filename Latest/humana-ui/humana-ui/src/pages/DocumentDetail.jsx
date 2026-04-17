import React, { useState, useEffect, useRef } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import {
    Box, Typography, Sheet, Divider,
    CircularProgress, Card, Chip, Alert, Table, Accordion, AccordionGroup, AccordionDetails, AccordionSummary,
    Dropdown, Menu, MenuButton, MenuItem
} from '@mui/joy';
import { chatWithDocument, getInsight, getDocumentAnalysis, getDownloadUrl } from '../services/api';
import SendIcon from '@mui/icons-material/Send';
import AutoAwesomeIcon from '@mui/icons-material/AutoAwesome';
import ChatIcon from '@mui/icons-material/Chat';
import PersonIcon from '@mui/icons-material/Person';
import CalendarTodayIcon from '@mui/icons-material/CalendarToday';
import PhoneIcon from '@mui/icons-material/Phone';
import LocalHospitalIcon from '@mui/icons-material/LocalHospital';
import WarningIcon from '@mui/icons-material/Warning';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import Input from '@mui/joy/Input';
import Button from '@mui/joy/Button';
import MoreVertIcon from '@mui/icons-material/MoreVert';
import FileDownloadIcon from '@mui/icons-material/FileDownload';
import ReactMarkdown from 'react-markdown';
import Plot from 'react-plotly.js';
import SearchablePDFViewer from '../components/SearchablePDFViewer';
import SearchableSidebar from '../components/SearchableSidebar';

export default function DocumentDetail() {
    const { id } = useParams();
    const [searchParams] = useSearchParams();
    const activeView = searchParams.get('view') || 'analysis';

    // Data States
    const [analysisData, setAnalysisData] = useState(null);
    const [analysisLoading, setAnalysisLoading] = useState(false);

    // Chat State
    const [chatQuery, setChatQuery] = useState('');
    const [chatHistory, setChatHistory] = useState([]);
    const [chatLoading, setChatLoading] = useState(false);
    const chatContainerRef = useRef(null);

    // Insight State
    const [insight, setInsight] = useState(null);
    const [insightLoading, setInsightLoading] = useState(false);

    // Searchable PDF State
    const viewerRef = useRef(null);

    // PDF iframe state
    const [pdfLoadError, setPdfLoadError] = useState(false);

    // Resizable divider state
    const [leftWidth, setLeftWidth] = useState(30);
    const isDragging = useRef(false);

    // Chart Toggle State
    const [chartType, setChartType] = useState('clinical'); // 'clinical' or 'icd'

    useEffect(() => {
        setAnalysisData(null);
        setInsight(null);
        setChatHistory([]);
        setChatQuery('');
        setAnalysisLoading(true);

        getDocumentAnalysis(id)
            .then(data => {
                setAnalysisData(data);
                setAnalysisLoading(false);
            })
            .catch(err => {
                console.error("Failed to fetch analysis", err);
                setAnalysisLoading(false);
            });
    }, [id]);

    useEffect(() => {
        if (activeView === 'insights' && !insight && !insightLoading) {
            setInsightLoading(true);
            getInsight(id)
                .then(data => {
                    setInsight(data.insight);
                    setInsightLoading(false);
                })
                .catch(() => setInsightLoading(false));
        }
    }, [activeView, id, insight, insightLoading]);

    const scrollToBottom = () => {
        if (chatContainerRef.current) {
            chatContainerRef.current.scrollTop = chatContainerRef.current.scrollHeight;
        }
    };

    const handleSendMessage = async () => {
        if (!chatQuery.trim()) return;
        const query = chatQuery;
        setChatQuery('');
        setChatHistory(prev => [...prev, { role: 'user', content: query }]);
        setChatLoading(true);

        try {
            const data = await chatWithDocument(query, id);
            setChatHistory(prev => [...prev, { role: 'assistant', content: data.answer }]);
        } catch (error) {
            setChatHistory(prev => [...prev, { role: 'assistant', content: "Error communicating with server." }]);
        } finally {
            setChatLoading(false);
        }
    };

    // Auto-scroll to bottom when chat history changes
    useEffect(() => {
        scrollToBottom();
    }, [chatHistory, chatLoading]);

    const handleDownload = (type) => {
        const url = getDownloadUrl(id, type);
        window.open(url, '_blank');
    };

    const renderPatientInfo = (info) => {
        if (!info) return null;
        
        // Helper function to split date and time
        const formatDateTime = (dateTimeStr) => {
            if (!dateTimeStr || dateTimeStr === 'N/A') return { date: 'N/A', time: '' };
            const parts = dateTimeStr.split(' ');
            if (parts.length >= 2) {
                return { date: parts[0], time: parts.slice(1).join(' ') };
            }
            return { date: dateTimeStr, time: '' };
        };

        const received = formatDateTime(info.received);
        const modified = formatDateTime(info.modified);

        return (
            <Card variant="soft" color="primary" sx={{ mb: 3, maxWidth: '900px' }}>
                <Typography level="title-md" startDecorator={<PersonIcon />}>Patient Information</Typography>
                <Divider sx={{ my: 1 }} />
                <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
                    {/* Row 1: Name, Patient ID, Gender/Age */}
                    <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 2 }}>
                        <Box><Typography level="body-xs">Name</Typography><Typography level="body-sm" fontWeight="lg">{info.name || 'N/A'}</Typography></Box>
                        <Box><Typography level="body-xs">Patient ID</Typography><Typography level="body-sm">{info.patient_id || 'N/A'}</Typography></Box>
                        <Box><Typography level="body-xs">Gender / Age</Typography><Typography level="body-sm">{info.gender || '-'} / {info.age || '-'}</Typography></Box>
                    </Box>
                    {/* Row 2: DOB, Phone */}
                    <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 2 }}>
                        <Box><Typography level="body-xs">DOB</Typography><Typography level="body-sm" startDecorator={<CalendarTodayIcon fontSize="small" />}>{info.dob || 'N/A'}</Typography></Box>
                        <Box>
                            <Typography level="body-xs">Phone</Typography>
                            <Typography level="body-sm" startDecorator={<PhoneIcon fontSize="small" />} sx={{ whiteSpace: 'nowrap' }}>
                                {info.phone || 'N/A'}
                            </Typography>
                        </Box>
                        <Box></Box>
                    </Box>
                    {/* Row 3: Source, Received, Modified */}
                    <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 2 }}>
                        <Box><Typography level="body-xs">Source</Typography><Typography level="body-sm" startDecorator={<LocalHospitalIcon fontSize="small" />}>{info.source || 'N/A'}</Typography></Box>
                        <Box>
                            <Typography level="body-xs">Received</Typography>
                            <Typography level="body-sm">{received.date}</Typography>
                            {received.time && <Typography level="body-sm">{received.time}</Typography>}
                        </Box>
                        <Box>
                            <Typography level="body-xs">Modified</Typography>
                            <Typography level="body-sm">{modified.date}</Typography>
                            {modified.time && <Typography level="body-sm">{modified.time}</Typography>}
                        </Box>
                    </Box>
                </Box>
            </Card>
        );
    };

    const renderSummaries = (summaries) => {
        if (!summaries) return null;
        return (
            <Box sx={{ mb: 3 }}>
                <Typography level="title-md" sx={{ mb: 1, color: 'text.secondary' }}>Section Summaries</Typography>
                <AccordionGroup size="lg" transition="0.2s">
                    {Object.entries(summaries).map(([section, text], index) =>
                        text && (
                            <Accordion key={index} defaultExpanded={['Reason for Visit', 'Encounter Details'].includes(section)}>
                                <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                                    <Typography level="title-sm">{section}</Typography>
                                </AccordionSummary>
                                <AccordionDetails>
                                    <Typography level="body-sm">{text}</Typography>
                                </AccordionDetails>
                            </Accordion>
                        )
                    )}
                </AccordionGroup>
            </Box>
        );
    };

    const renderICDItems = (icdGroups) => {
        if (!icdGroups || Object.keys(icdGroups).length === 0) return null;

        return (
            <Box sx={{ mb: 3 }}>
                <Typography level="title-md" sx={{ mb: 1, color: 'text.secondary' }}>Medical Coding (ICD-10)</Typography>
                <AccordionGroup>
                    {Object.entries(icdGroups).map(([groupName, items]) =>
                        items.length > 0 && (
                            <Accordion key={groupName}>
                                <AccordionSummary>{groupName} <Chip size="sm" sx={{ ml: 1 }}>{items.length}</Chip></AccordionSummary>
                                <AccordionDetails>
                                    <Table size="sm" aria-label="icd table">
                                        <thead>
                                            <tr>
                                                <th style={{ width: '40%' }}>Term</th>
                                                <th style={{ width: '15%' }}>Code</th>
                                                <th>Description</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {items.map((item, idx) => (
                                                <tr key={idx}>
                                                    <td><Typography level="body-xs" fontWeight="lg">{item.term}</Typography></td>
                                                    <td>
                                                        <Chip color="danger" variant="solid" size="sm" startDecorator={<WarningIcon />}>
                                                            {item.icd_code}
                                                        </Chip>
                                                    </td>
                                                    <td><Typography level="body-xs">{item.description || item.title}</Typography></td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </Table>
                                </AccordionDetails>
                            </Accordion>
                        )
                    )}
                </AccordionGroup>
            </Box>
        );
    };

    const renderClinicalSectionsChart = () => {
        if (!analysisData) return <CircularProgress />;

        const { patient_info, section_summaries, icd_items } = analysisData;
        const labels = [];
        const parents = [];
        const values = [];
        const hovertemplates = [];
        const colors = [];
        const text = [];

        // High-contrast palette tuned for readability on all rings
        const palette = ["#005A99", "#0077C8", "#3399FF", "#71C5E8", "#BDE069", "#C5E86C"];

        const root_color = palette[4];         // patient
        const level1_color = palette[0];       // document type
        const level2_colors = [palette[1], palette[2], palette[3]]; // sections
        const icd_color = palette[5];          // ICD leaves

        // Root
        const patient_name = patient_info?.name || "Patient";
        labels.push(patient_name);
        parents.push("");
        values.push(100);
        hovertemplates.push(
            `<b>Name:</b> ${patient_info?.name || 'N/A'}<br>` +
            `<b>Phone:</b> ${patient_info?.phone || 'N/A'}<br>` +
            `<b>DOB:</b> ${patient_info?.dob || 'N/A'}<br>` +
            `<b>Gender:</b> ${patient_info?.gender || 'N/A'}<br>` +
            `<b>Age:</b> ${patient_info?.age || 'N/A'}<br>` +
            `<b>Patient ID:</b> ${patient_info?.patient_id || 'N/A'}<br>` +
            `<b>Type:</b> ${patient_info?.type || 'N/A'}<br>` +
            `<b>Source:</b> ${patient_info?.source || 'N/A'}<br>` +
            `<b>Received:</b> ${patient_info?.received || 'N/A'}<br>` +
            `<b>Modified:</b> ${patient_info?.modified || 'N/A'}<br><extra></extra>`
        );
        colors.push(root_color);
        text.push(patient_name);

        // Level 1 - Document Type
        const doc_type = patient_info?.type || "Document";
        labels.push(doc_type);
        parents.push(patient_name);
        values.push(100);
        hovertemplates.push(`<b>Type:</b> ${doc_type}<extra></extra>`);
        colors.push(level1_color);
        text.push(doc_type);

        // Level 2 & 3 - Sections + ICDs
        const sections = Object.entries(section_summaries || {});
        const section_value = 100 / (sections.length || 1);
        let icd_counter = 0;

        sections.forEach(([section, summary], i) => {
            labels.push(section);
            parents.push(doc_type);
            values.push(section_value);
            hovertemplates.push(`<b>${section}</b><br>${summary}<extra></extra>`);
            colors.push(level2_colors[i % level2_colors.length]);
            text.push(section);

            const icd_list = (icd_items || {})[section] || [];
            const icd_value = section_value / (icd_list.length || 1);

            icd_list.forEach(icd => {
                const internal_label = `${icd.icd_code}::${icd_counter}`;
                const display_label = `${icd.icd_code}: ${icd.term}`;

                labels.push(internal_label);
                parents.push(section);
                values.push(icd_value);
                hovertemplates.push(
                    `<b>ICD:</b> ${icd.icd_code}<br>` +
                    `<b>Term:</b> ${icd.term}<br>` +
                    `<b>Description:</b> ${icd.description || icd.title}<extra></extra>`
                );
                colors.push(icd_color);
                text.push(display_label);
                icd_counter++;
            });
        });

        return (
            <Plot
                data={[{
                    type: 'sunburst',
                    labels,
                    parents,
                    values,
                    hovertemplate: hovertemplates,
                    text,
                    textinfo: "text",
                    marker: { colors, line: { width: 2, color: "#FFFFFF" } },
                    branchvalues: "total",
                    insidetextorientation: 'radial',
                    insidetextfont: { size: 11 },
                    leaf: { opacity: 0.95 },
                    maxdepth: 4
                }]}
                layout={{
                    margin: { t: 10, l: 10, r: 10, b: 10 },
                    autosize: true,
                    paper_bgcolor: "#f0f4f8",
                    plot_bgcolor: "#f0f4f8"
                }}
                useResizeHandler={true}
                style={{ width: "100%", height: "100%" }}
                config={{ responsive: true }}
            />
        );
    };

    const renderICDGroupsChart = () => {
        if (!analysisData) return <CircularProgress />;

        const { patient_info, icd_items } = analysisData;
        const labels = [];
        const parents = [];
        const values = [];
        const hovertemplates = [];
        const colors = [];
        const text = [];

        const palette = ["#71C5E8", "#BDE069", "#C5E86C", "#005A99", "#338CC1", "#80B3D6", "#99CCE8", "#0077C8"];

        const root_color = palette[1]; // Yellow-Green for patient
        const level1_color = palette[7]; // Blue for document type
        const level2_color = palette[0]; // Light blue for ALL ICD chapters (same color)
        const level3_color = palette[0]; // Light blue for ICD codes
        const level4_color = palette[2]; // Yellow-Green for disease names

        // Collect all ICD codes
        const allICDs = [];
        Object.values(icd_items || {}).forEach(icdList => {
            allICDs.push(...icdList);
        });

        if (allICDs.length === 0) {
            return <Alert color="warning">No ICD codes available</Alert>;
        }

        // Group by ICD chapter (first letter)
        const icdByChapter = {};
        allICDs.forEach(icd => {
            const chapter = icd.icd_code.charAt(0).toUpperCase();
            if (!icdByChapter[chapter]) {
                icdByChapter[chapter] = [];
            }
            icdByChapter[chapter].push(icd);
        });

        // Root
        const patient_name = patient_info?.name || "Patient";
        labels.push(patient_name);
        parents.push("");
        values.push(100);
        hovertemplates.push(
            `<b>Name:</b> ${patient_info?.name || 'N/A'}<br>` +
            `<b>Phone:</b> ${patient_info?.phone || 'N/A'}<br>` +
            `<b>DOB:</b> ${patient_info?.dob || 'N/A'}<br>` +
            `<b>Gender:</b> ${patient_info?.gender || 'N/A'}<br>` +
            `<b>Age:</b> ${patient_info?.age || 'N/A'}<br>` +
            `<b>Patient ID:</b> ${patient_info?.patient_id || 'N/A'}<br><extra></extra>`
        );
        colors.push(root_color);
        text.push(patient_name);

        // Level 1 - Document Type
        const doc_type = patient_info?.type || "Clinical Notes";
        labels.push(doc_type);
        parents.push(patient_name);
        values.push(100);
        hovertemplates.push(`<b>Type:</b> ${doc_type}<extra></extra>`);
        colors.push(level1_color);
        text.push(doc_type);

        // Level 2 - ICD Chapters
        const chapters = Object.keys(icdByChapter).sort();
        const chapter_value = 100 / chapters.length;
        let icd_counter = 0;

        chapters.forEach((chapter, i) => {
            labels.push(chapter);
            parents.push(doc_type);
            values.push(chapter_value);
            hovertemplates.push(`<b>ICD Chapter:</b> ${chapter}<br><b>Codes:</b> ${icdByChapter[chapter].length}<extra></extra>`);
            colors.push(level2_color);
            text.push(chapter);

            // Level 3 - ICD Codes
            const icd_list = icdByChapter[chapter];
            const icd_value = chapter_value / icd_list.length;

            icd_list.forEach(icd => {
                const icdCodeLabel = `${icd.icd_code}_code::${icd_counter}`;
                
                labels.push(icdCodeLabel);
                parents.push(chapter);
                values.push(icd_value);
                hovertemplates.push(
                    `<b>ICD Code:</b> ${icd.icd_code}<br>` +
                    `<b>Term:</b> ${icd.term}<extra></extra>`
                );
                colors.push(level3_color);
                text.push(icd.icd_code);

                // Level 4 - Disease Name/Description
                const diseaseLabel = `${icd.icd_code}_disease::${icd_counter}`;
                const diseaseName = icd.term || icd.description || icd.title || 'Unknown';
                
                labels.push(diseaseLabel);
                parents.push(icdCodeLabel);
                values.push(icd_value);
                hovertemplates.push(
                    `<b>ICD:</b> ${icd.icd_code}<br>` +
                    `<b>Term:</b> ${icd.term}<br>` +
                    `<b>Description:</b> ${icd.description || icd.title}<extra></extra>`
                );
                colors.push(level4_color);
                text.push(diseaseName);
                
                icd_counter++;
            });
        });

        return (
            <Plot
                data={[{
                    type: 'sunburst',
                    labels,
                    parents,
                    values,
                    hovertemplate: hovertemplates,
                    text,
                    textinfo: "text",
                    marker: { colors, line: { width: 2, color: "#FFFFFF" } },
                    branchvalues: "total",
                    insidetextorientation: 'radial',
                    insidetextfont: { size: 12 },
                    leaf: { opacity: 1 },
                    level: 0
                }]}
                layout={{
                    // Slightly more margin than Clinical chart so the ICD chart renders a bit smaller
                    // Extra top margin to nudge the chart downward a bit
                    margin: { t: 48, l: 24, r: 24, b: 24 },
                    autosize: true,
                    paper_bgcolor: "#f0f4f8",
                    plot_bgcolor: "#f0f4f8"
                }}
                useResizeHandler={true}
                style={{ width: "92%", height: "92%" }}
                config={{ responsive: true }}
            />
        );
    };

    const renderSunburstChart = () => {
        return (
            <Box sx={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', bgcolor: '#f0f4f8' }}>
                {/* Toggle Buttons */}
                <Box sx={{ p: 1, display: 'flex', gap: 1, justifyContent: 'center', flexShrink: 0 }}>
                    <Button
                        size="sm"
                        variant={chartType === 'clinical' ? 'solid' : 'outlined'}
                        color="primary"
                        onClick={() => setChartType('clinical')}
                    >
                        Clinical Sections
                    </Button>
                    <Button
                        size="sm"
                        variant={chartType === 'icd' ? 'solid' : 'outlined'}
                        color="primary"
                        onClick={() => setChartType('icd')}
                    >
                        ICD Groups
                    </Button>
                </Box>

                {/* Chart Display */}
                <Box sx={{ flex: 1, minHeight: 0, display: 'flex', justifyContent: 'center', alignItems: 'stretch', px: 1, pb: 1 }}>
                    {chartType === 'clinical' ? renderClinicalSectionsChart() : renderICDGroupsChart()}
                </Box>
            </Box>
        );
    };

    const renderContent = () => {
        switch (activeView) {
            case 'analysis':
                return (
                    <Box sx={{ p: 3, overflowY: 'auto', flex: 1, minHeight: 0, bgcolor: 'background.body' }}>
                        {analysisLoading && <CircularProgress />}
                        {!analysisLoading && analysisData && (
                            <>
                                <Box sx={{ mb: 2, display: 'flex', gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
                                    <Chip color={analysisData.is_healthcare ? "success" : "neutral"}>
                                        {analysisData.is_healthcare ? "Healthcare Document" : "Standard Doc"}
                                    </Chip>
                                    {analysisData.document_type && <Chip variant="outlined" color="primary">{analysisData.document_type}</Chip>}
                                </Box>
                                {renderPatientInfo(analysisData.patient_info)}
                                {renderSummaries(analysisData.section_summaries)}
                                {renderICDItems(analysisData.icd_items)}
                            </>
                        )}
                        {!analysisLoading && !analysisData && <Alert color="warning">No analysis data available.</Alert>}
                    </Box>
                );

            case 'insights':
                return (
                    <Box sx={{ p: 3, overflowY: 'auto', flex: 1, minHeight: 0 }}>
                        <Typography level="h3" startDecorator={<AutoAwesomeIcon />}>Insights</Typography>
                        {insightLoading ? (
                            <CircularProgress sx={{ mt: 2 }} />
                        ) : (
                            <Box sx={{ mt: 2, '& p': { mb: 1 } }}>
                                <ReactMarkdown>{insight || "No insights generated yet."}</ReactMarkdown>
                            </Box>
                        )}
                    </Box>
                );

            case 'chart':
                return renderSunburstChart();

            case 'chat':
                return (
                    <Box sx={{ display: 'flex', flexDirection: 'column', flex: 1, height: '100%' }}>
                        <Box 
                            ref={chatContainerRef}
                            sx={{ flex: 1, overflowY: 'auto', p: 2, display: 'flex', flexDirection: 'column', gap: 2 }}
                        >
                            {chatHistory.length === 0 && (
                                <Box sx={{ mt: 4, textAlign: 'center', color: 'neutral.500' }}>
                                    <ChatIcon sx={{ fontSize: 48, mb: 1 }} />
                                    <Typography>Ask a question about this document.</Typography>
                                </Box>
                            )}
                            {chatHistory.map((msg, i) => (
                                <Sheet
                                    key={i}
                                    variant={msg.role === 'user' ? 'solid' : 'soft'}
                                    color={msg.role === 'user' ? 'primary' : 'neutral'}
                                    sx={{
                                        p: 2,
                                        borderRadius: 'lg',
                                        alignSelf: msg.role === 'user' ? 'flex-end' : 'flex-start',
                                        maxWidth: '80%'
                                    }}
                                >
                                    <Box sx={{
                                        color: msg.role === 'user' ? 'common.white' : 'text.primary',
                                        '& p': { m: 0, fontSize: '0.875rem' },
                                        '& ul, & ol': { pl: 2, m: 0 },
                                        '& li': { fontSize: '0.875rem' },
                                        '& pre': { whiteSpace: 'pre-wrap', wordBreak: 'break-all' }
                                    }}>
                                        {msg.role === 'assistant' ? (
                                            <ReactMarkdown>{msg.content}</ReactMarkdown>
                                        ) : (
                                            <Typography level="body-sm" textColor="inherit">
                                                {msg.content}
                                            </Typography>
                                        )}
                                    </Box>
                                </Sheet>
                            ))}
                            {chatLoading && <CircularProgress size="sm" sx={{ alignSelf: 'flex-start', ml: 2 }} />}
                        </Box>
                        <Divider />
                        <Box sx={{ p: 2, display: 'flex', gap: 1, bgcolor: 'background.level1' }}>
                            <Input
                                fullWidth
                                placeholder="Type your query..."
                                value={chatQuery}
                                onChange={(e) => setChatQuery(e.target.value)}
                                onKeyDown={(e) => e.key === 'Enter' && handleSendMessage()}
                            />
                            <Button onClick={handleSendMessage} disabled={chatLoading}>
                                <SendIcon />
                            </Button>
                        </Box>
                    </Box>
                );

            case 'searchable':
                return (
                    <SearchableSidebar
                        fileId={id}
                        viewerRef={viewerRef}
                        onChunkClick={(chunk) => {
                            if (viewerRef.current) {
                                viewerRef.current.highlightSection(
                                    chunk['Page Number'],
                                    chunk.ParagraphIDCoordinates,
                                    chunk.LineIDCoordinates
                                );
                            }
                        }}
                    />
                );

            default:
                return null;
        }
    };

    const handleMouseDown = (e) => {
        if (activeView === 'searchable') {
            e.preventDefault();
            isDragging.current = true;
            document.body.style.userSelect = 'none';
            document.body.style.cursor = 'col-resize';
        }
    };

    const handleMouseMove = (e) => {
        if (!isDragging.current) return;
        if (activeView !== 'searchable') return;
        const container = e.currentTarget;
        const rect = container.getBoundingClientRect();
        const newWidth = ((e.clientX - rect.left) / rect.width) * 100;
        if (newWidth > 20 && newWidth < 50) {
            setLeftWidth(newWidth);
        }
    };

    const handleMouseUp = () => {
        if (isDragging.current) {
            isDragging.current = false;
            document.body.style.userSelect = '';
            document.body.style.cursor = '';
        }
    };

    useEffect(() => {
        document.addEventListener('mouseup', handleMouseUp);
        return () => document.removeEventListener('mouseup', handleMouseUp);
    }, []);

    // Reset PDF error state when view changes
    useEffect(() => {
        setPdfLoadError(false);
    }, [activeView, id]);

    return (
        <Box 
            sx={{ display: 'flex', flex: 1, overflow: 'hidden', height: '100%' }}
            onMouseMove={handleMouseMove}
        >
            {/* LEFT PANE - Content (analysis/chat/insights/sidebar/chart) */}
            <Box
                sx={{
                    width:
                        activeView === 'chart' ? '100%' :
                            activeView === 'searchable' ? `${leftWidth}%` :
                                '50%',
                    display: 'flex',
                    flexDirection: 'column',
                    borderRight: activeView === 'chart' ? 'none' : '1px solid',
                    borderColor: 'divider',
                    overflowY: 'auto',
                }}
            >
                {renderContent()}
            </Box>

            {/* RESIZABLE DIVIDER */}
            {activeView === 'searchable' && (
                <Box
                    onMouseDown={handleMouseDown}
                    sx={{
                        width: '4px',
                        cursor: 'col-resize',
                        bgcolor: 'divider',
                        '&:hover': {
                            bgcolor: 'primary.main',
                            width: '6px'
                        },
                        transition: 'all 0.2s',
                        flexShrink: 0,
                        position: 'relative',
                        '&::after': {
                            content: '""',
                            position: 'absolute',
                            top: '50%',
                            left: '50%',
                            transform: 'translate(-50%, -50%)',
                            width: '20px',
                            height: '40px',
                            cursor: 'col-resize'
                        }
                    }}
                />
            )}

            {activeView !== 'chart' && (
                <Box
                    sx={{
                        width:
                            activeView === 'searchable' ? `${100 - leftWidth}%` :
                                '50%',
                        bgcolor: 'neutral.100',
                        display: 'flex',
                        flexDirection: 'column',
                        height: '100%',
                        overflow: 'hidden'
                    }}
                >
                    <Box
                        sx={{
                            p: 1,
                            borderBottom: '1px solid',
                            borderColor: 'divider',
                            bgcolor: 'background.surface',
                            flexShrink: 0
                        }}
                    >
                        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
                            <Typography level="title-sm">
                                {analysisData?.filename || id}
                            </Typography>
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                                <Dropdown>
                                    <MenuButton
                                        slots={{ root: Button }}
                                        slotProps={{ root: { variant: 'plain', color: 'neutral', size: 'sm' } }}
                                    >
                                        <MoreVertIcon />
                                    </MenuButton>
                                    <Menu placement="bottom-end">
                                        <MenuItem onClick={() => handleDownload('pdf')}>
                                            <FileDownloadIcon /> Download PDF
                                        </MenuItem>
                                        <MenuItem onClick={() => handleDownload('json')}>
                                            <FileDownloadIcon /> Download JSON
                                        </MenuItem>
                                        <MenuItem onClick={() => window.open(`http://localhost:8009/outputs/${id}/output.pdf`, '_blank')}>
                                            <FileDownloadIcon /> Open in New Tab
                                        </MenuItem>
                                    </Menu>
                                </Dropdown>
                            </Box>
                        </Box>
                    </Box>

                    <Box
                        sx={{
                            flex: 1,
                            overflowY: 'auto',
                            position: 'relative'
                        }}
                    >
                        {activeView === 'searchable' ? (
                            <SearchablePDFViewer
                                ref={viewerRef}
                                fileId={id}
                            />
                        ) : pdfLoadError ? (
                            <Box
                                sx={{
                                    display: 'flex',
                                    flexDirection: 'column',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    height: '100%',
                                    p: 4,
                                    textAlign: 'center',
                                    bgcolor: 'background.level1'
                                }}
                            >
                                <Alert color="warning" sx={{ mb: 2, maxWidth: '400px' }}>
                                    PDF cannot be displayed in iframe due to browser security restrictions.
                                </Alert>
                                <Button
                                    variant="solid"
                                    color="primary"
                                    onClick={() => window.open(`http://localhost:8009/outputs/${id}/output.pdf`, '_blank')}
                                    sx={{ mb: 2 }}
                                >
                                    Open PDF in New Tab
                                </Button>
                                <Button
                                    variant="outlined"
                                    color="neutral"
                                    onClick={() => {
                                        setPdfLoadError(false);
                                        // Force iframe reload
                                        const iframe = document.querySelector('iframe[title="PDF Viewer"]');
                                        if (iframe) {
                                            const currentSrc = iframe.src;
                                            iframe.src = currentSrc;
                                        }
                                    }}
                                >
                                    Try Again
                                </Button>
                            </Box>
                        ) : (
                            <iframe
                                title="PDF Viewer"
                                src={`http://localhost:8009/outputs/${id}/output.pdf`}
                                allow="autoplay; fullscreen; picture-in-picture; microphone; speaker-selection"
                                style={{
                                    width: '100%',
                                    height: '100%',
                                    border: 'none',
                                    background: 'white',
                                }}
                                onLoad={() => setPdfLoadError(false)}
                                onError={() => {
                                    console.error('PDF iframe failed to load');
                                    setPdfLoadError(true);
                                }}
                            />
                        )}
                    </Box>
                </Box>
            )}
        </Box>
    );
}