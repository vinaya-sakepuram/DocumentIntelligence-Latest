import React, { useState, useEffect } from 'react';
import { useParams } from 'react-router-dom';
import { Box, Typography, CircularProgress, Alert, Button } from '@mui/joy';
import { getCombinedChartData } from '../services/api';
import Plot from 'react-plotly.js';

export default function CombinedChart() {
    const { patientId, uploadId } = useParams();
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [chartData, setChartData] = useState(null);
    const [chartType, setChartType] = useState('clinical'); // 'clinical' or 'icd'

    useEffect(() => {
        console.log('CombinedChart mounted with:', { patientId, uploadId });
        
        if (!patientId || !uploadId) {
            setError(`Missing parameters - Patient ID: ${patientId}, Upload ID: ${uploadId}`);
            setLoading(false);
            return;
        }

        setLoading(true);
        getCombinedChartData(patientId, uploadId)
            .then(data => {
                console.log('Combined chart data received:', data);
                setChartData(data);
                setLoading(false);
            })
            .catch(err => {
                console.error("Failed to load combined chart", err);
                setError(err.response?.data?.detail || err.message || "Failed to load combined chart");
                setLoading(false);
            });
    }, [patientId, uploadId]);

    const renderClinicalSectionsChart = () => {
        if (!chartData) return null;

        console.log('Rendering chart with data:', chartData);

        // Simple fallback chart if complex data structure fails
        if (!chartData.combined_section_summaries || Object.keys(chartData.combined_section_summaries).length === 0) {
            return (
                <Box sx={{ width: '100%', height: '100%', display: 'flex', justifyContent: 'center', alignItems: 'center', bgcolor: '#f0f4f8' }}>
                    <Plot
                        data={[{
                            type: 'pie',
                            labels: chartData.documents?.map(d => d.document_type) || ['Document 1', 'Document 2'],
                            values: chartData.documents?.map(() => 1) || [1, 1],
                            textinfo: 'label+percent',
                            textposition: 'outside'
                        }]}
                        layout={{
                            title: `Combined Chart - Patient ${patientId}`,
                            margin: { t: 60, l: 40, r: 40, b: 40 },
                            autosize: true,
                            paper_bgcolor: "#f0f4f8",
                            plot_bgcolor: "#f0f4f8"
                        }}
                        useResizeHandler={true}
                        style={{ width: "100%", height: "100%" }}
                        config={{ responsive: true }}
                    />
                </Box>
            );
        }

        const { patient_info, combined_section_summaries, combined_icd_items } = chartData;

        const labels = [];
        const parents = [];
        const values = [];
        const hovertemplates = [];
        const colors = [];
        const text = [];

        const palette = ["#71C5E8", "#BDE069", "#C5E86C", "#005A99", "#338CC1", "#80B3D6", "#99CCE8", "#0077C8"];
        const root_color = palette[3];
        const level1_color = palette[7];
        const level2_colors = [palette[0], palette[1], palette[2], palette[4], palette[5]];
        const icd_color = palette[6];

        // Root - Patient
        const patient_name = patient_info?.name || `Patient ${patientId}`;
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
            `<b>Documents:</b> ${chartData.document_count}<br><extra></extra>`
        );
        colors.push(root_color);
        text.push(patient_name);

        // Level 1 - Document Types
        const docTypes = Object.keys(combined_icd_items || {});
        const docTypeValue = 100 / (docTypes.length || 1);

        docTypes.forEach((docType, idx) => {
            labels.push(docType);
            parents.push(patient_name);
            values.push(docTypeValue);
            hovertemplates.push(`<b>Type:</b> ${docType}<extra></extra>`);
            colors.push(level1_color);
            text.push(docType);

            // Level 2 - Sections for this document type
            const sectionsForDoc = Object.entries(combined_section_summaries || {})
                .filter(([key]) => key.startsWith(docType));
            
            const sectionValue = docTypeValue / (sectionsForDoc.length || 1);

            sectionsForDoc.forEach(([section, summary], sIdx) => {
                const sectionName = section.replace(`${docType} - `, '');
                labels.push(section);
                parents.push(docType);
                values.push(sectionValue);
                hovertemplates.push(`<b>${sectionName}</b><br>${summary}<extra></extra>`);
                colors.push(level2_colors[sIdx % level2_colors.length]);
                text.push(sectionName);

                // Level 3 - ICD codes for this section
                const icdItems = combined_icd_items[docType];
                if (icdItems && typeof icdItems === 'object') {
                    const icdForSection = icdItems[sectionName] || [];
                    const icdValue = sectionValue / (icdForSection.length || 1);

                    icdForSection.forEach((icd, iIdx) => {
                        const icdLabel = `${icd.icd_code}::${idx}_${sIdx}_${iIdx}`;
                        const displayLabel = `${icd.icd_code}: ${icd.term}`;

                        labels.push(icdLabel);
                        parents.push(section);
                        values.push(icdValue);
                        hovertemplates.push(
                            `<b>ICD:</b> ${icd.icd_code}<br>` +
                            `<b>Term:</b> ${icd.term}<br>` +
                            `<b>Description:</b> ${icd.description || icd.title}<extra></extra>`
                        );
                        colors.push(icd_color);
                        text.push(displayLabel);
                    });
                }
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
                        insidetextfont: { size: 16 }
                    }]}
                    layout={{
                        // Match the per-document Clinical Sections chart sizing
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
        if (!chartData) return null;

        const { patient_info, combined_icd_items } = chartData;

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

        // Root - Patient
        const patient_name = patient_info?.name || `Patient ${patientId}`;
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
            `<b>Documents:</b> ${chartData.document_count}<br><extra></extra>`
        );
        colors.push(root_color);
        text.push(patient_name);

        // Level 1 - Document Types
        const docTypes = Object.keys(combined_icd_items || {});
        const docTypeValue = 100 / (docTypes.length || 1);

        docTypes.forEach((docType, docIdx) => {
            labels.push(docType);
            parents.push(patient_name);
            values.push(docTypeValue);
            hovertemplates.push(`<b>Type:</b> ${docType}<extra></extra>`);
            colors.push(level1_color);
            text.push(docType);

            // Collect ICD codes for this document type and group by chapter
            const icdByChapter = {};
            const icdItems = combined_icd_items[docType];
            
            if (icdItems && typeof icdItems === 'object') {
                Object.values(icdItems).forEach(icdList => {
                    if (Array.isArray(icdList)) {
                        icdList.forEach(icd => {
                            const chapter = icd.icd_code.charAt(0).toUpperCase();
                            if (!icdByChapter[chapter]) {
                                icdByChapter[chapter] = [];
                            }
                            // Avoid duplicates within this document type
                            const exists = icdByChapter[chapter].some(existing => existing.icd_code === icd.icd_code);
                            if (!exists) {
                                icdByChapter[chapter].push(icd);
                            }
                        });
                    }
                });
            }

            // Level 2 - ICD Chapters for this document type
            const chapters = Object.keys(icdByChapter).sort();
            const chapterValue = docTypeValue / (chapters.length || 1);

            chapters.forEach((chapter, chIdx) => {
                const chapterLabel = `${docType}_${chapter}`;
                labels.push(chapterLabel);
                parents.push(docType);
                values.push(chapterValue);
                hovertemplates.push(`<b>ICD Chapter:</b> ${chapter}<br><b>Codes:</b> ${icdByChapter[chapter].length}<extra></extra>`);
                colors.push(level2_color);
                text.push(chapter);

                // Level 3 - ICD Codes for this chapter
                const icd_list = icdByChapter[chapter];
                const icd_value = chapterValue / icd_list.length;

                icd_list.forEach((icd, icdIdx) => {
                    const icdCodeLabel = `${icd.icd_code}_code::${docIdx}_${chIdx}_${icdIdx}`;
                    
                    labels.push(icdCodeLabel);
                    parents.push(chapterLabel);
                    values.push(icd_value);
                    hovertemplates.push(
                        `<b>ICD Code:</b> ${icd.icd_code}<br>` +
                        `<b>Term:</b> ${icd.term}<extra></extra>`
                    );
                    colors.push(level3_color);
                    text.push(icd.icd_code);

                    // Level 4 - Disease Name/Description
                    const diseaseLabel = `${icd.icd_code}_disease::${docIdx}_${chIdx}_${icdIdx}`;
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
                });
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
                    margin: { t: 20, l: 20, r: 20, b: 20 },
                    autosize: true,
                    paper_bgcolor: "#f0f4f8",
                    plot_bgcolor: "#f0f4f8"
                }}
                useResizeHandler={true}
                style={{ width: "98%", height: "98%" }}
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

    if (loading) {
        return (
            <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh' }}>
                <CircularProgress />
            </Box>
        );
    }

    if (error) {
        return (
            <Box sx={{ p: 4 }}>
                <Alert color="danger">{error}</Alert>
            </Box>
        );
    }

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', height: '100vh' }}>
            {/* Header */}
            <Box sx={{ p: 1, borderBottom: '1px solid', borderColor: 'divider', bgcolor: 'background.surface' }}>
                <Typography level="h5" sx={{ fontSize: '1.1rem', mb: 0.5 }}>
                    Patient {patientId} - {chartData?.document_count} Docs
                </Typography>
            </Box>

            {/* Chart */}
            <Box sx={{ flex: 1, overflow: 'hidden' }}>
                {renderSunburstChart()}
            </Box>
        </Box>
    );
}
