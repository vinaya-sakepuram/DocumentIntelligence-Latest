import React, { useEffect, useMemo, useRef, useState, useImperativeHandle, forwardRef, useCallback } from 'react';
import * as pdfjsLib from 'pdfjs-dist';

// Set worker path - using a consistent CDN version
//background thread to process PDFs efficiently.
pdfjsLib.GlobalWorkerOptions.workerSrc = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js`;

const clamp = (n, min, max) => Math.max(min, Math.min(max, n));

const SearchablePDFViewer = forwardRef(({ fileId, scale: initialScale = 1.2, mode = 'interactive' }, ref) => {
    const containerRef = useRef(null);
    const scrollRef = useRef(null);
    const [pdfDoc, setPdfDoc] = useState(null);
    const [pageElements, setPageElements] = useState({});
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);

    // Viewer controls
    const [scale, setScale] = useState(initialScale);
    const [rotation, setRotation] = useState(0); // 0, 90, 180, 270
    const [currentPage, setCurrentPage] = useState(1);
    const [isFullscreen, setIsFullscreen] = useState(false);

    // Selection State
    const [isSelectionMode, setIsSelectionMode] = useState(false);
    const [selectionText, setSelectionText] = useState('');
    const dragData = useRef({ isDragging: false, startX: 0, startY: 0, activeBox: null });

    // New states for Contents and Tools menu
    const [showContents, setShowContents] = useState(false);
    const [showToolsMenu, setShowToolsMenu] = useState(false);
    const [outline, setOutline] = useState([]);
    const [activeTool, setActiveTool] = useState(null); // 'highlight', 'draw', 'erase', 'text', 'read'
    const toolsMenuRef = useRef(null);

    // Annotation states
    const [highlights, setHighlights] = useState([]);
    const [drawings, setDrawings] = useState([]);
    const [textAnnotations, setTextAnnotations] = useState([]);
    const [isDrawing, setIsDrawing] = useState(false);
    const [currentDrawing, setCurrentDrawing] = useState([]);

    // Undo functionality
    const [history, setHistory] = useState([]);
    const [historyIndex, setHistoryIndex] = useState(-1);

    const [isReading, setIsReading] = useState(false);
    const speechSynthesisRef = useRef(null);
    const [activeTextInput, setActiveTextInput] = useState(null);
    const textInputRef = useRef(null);
    const [textColor, setTextColor] = useState('#0000ff');
    const [textSize, setTextSize] = useState(14);
    const [showTextColorPicker, setShowTextColorPicker] = useState(false);
    const textColorPickerRef = useRef(null);
    const [textUnderline, setTextUnderline] = useState(false);
    const [textStrikethrough, setTextStrikethrough] = useState(false);

    // Tool settings
    const [highlightColor, setHighlightColor] = useState('rgba(255, 255, 0, 0.4)');
    const [highlightThickness, setHighlightThickness] = useState(2);
    const [drawColor, setDrawColor] = useState('#0066cc');
    const [drawThickness, setDrawThickness] = useState(2);
    const [showColorPicker, setShowColorPicker] = useState(false);
    const colorPickerRef = useRef(null);

    const pdfUrl = useMemo(() => {
        if (!fileId) return null;
        return `http://localhost:8009/outputs/${fileId}/output.pdf`;
    }, [fileId]);

    // Save current state to history
    const saveToHistory = useCallback(() => {
        const currentState = {
            highlights: [...highlights],
            drawings: [...drawings],
            textAnnotations: [...textAnnotations],
            timestamp: Date.now()
        };
        
        setHistory(prev => {
            // Remove any future history if we're not at the end
            const newHistory = prev.slice(0, historyIndex + 1);
            // Add new state
            newHistory.push(currentState);
            // Keep only last 50 states to prevent memory issues
            return newHistory.slice(-50);
        });
        
        setHistoryIndex(prev => {
            const newIndex = Math.min(prev + 1, 49);
            return newIndex;
        });
    }, [highlights, drawings, textAnnotations, historyIndex]);

    // Undo function
    const handleUndo = () => {
        if (historyIndex > 0) {
            const previousState = history[historyIndex - 1];
            setHighlights(previousState.highlights);
            setDrawings(previousState.drawings);
            setTextAnnotations(previousState.textAnnotations);
            setHistoryIndex(prev => prev - 1);
        } else {
            // If no history, clear everything (original behavior)
            clearHighlightsInternal();
            setHighlights([]);
            setDrawings([]);
            setTextAnnotations([]);
        }
        
        // Always clear section highlights (DOM-based highlights) when undo is clicked
        clearHighlightsInternal();
    };

    useImperativeHandle(ref, () => ({
        setSelectionMode: (mode) => {
            setIsSelectionMode(mode);
            if (containerRef.current) {
                containerRef.current.style.userSelect = mode ? 'none' : 'auto';
                containerRef.current.style.cursor = mode ? 'url("data:image/svg+xml;utf8,<svg xmlns=\'http://www.w3.org/2000/svg\' width=\'5\' height=\'5\' viewBox=\'0 0 5 5\'><rect x=\'0.5\' y=\'0.5\' width=\'4\' height=\'4\' fill=\'none\' stroke=\'black\' stroke-width=\'1\'/></svg>") 2.5 2.5, crosshair' : 'default';
            }
            if (!mode) {
                clearSelectionBox();
                setSelectionText('');
            }
        },
        clearHighlights: () => {
            clearHighlightsInternal();
        },
        highlightSection: (pageNum, paragraphCoords, lineCoordsMap) => {
            try {
                const pageNumInt = parseInt(pageNum, 10);
                clearHighlightsInternal();

                const wrapper = document.getElementById(`page-wrapper-${pageNumInt}`);
                if (!wrapper) {
                    return;
                }

                wrapper.scrollIntoView({ behavior: 'smooth', block: 'center' });

                const DPI = 72;
                const createHighlight = (polygon, type) => {
                    if (!polygon || polygon.length < 8) {
                        return null;
                    }

                    const xs = [polygon[0], polygon[2], polygon[4], polygon[6]];
                    const ys = [polygon[1], polygon[3], polygon[5], polygon[7]];
                    const minX_in = Math.min(...xs);
                    const minY_in = Math.min(...ys);
                    const maxX_in = Math.max(...xs);
                    const maxY_in = Math.max(...ys);

                    const left = minX_in * DPI * scale;
                    const top = minY_in * DPI * scale;
                    const width = (maxX_in - minX_in) * DPI * scale;
                    const height = (maxY_in - minY_in) * DPI * scale;

                    const div = document.createElement('div');
                    div.className = type === 'section' ? 'highlight-overlay section-highlight' : 'highlight-overlay line-highlight';

                    // High visibility styles for debugging
                    const styles = type === 'section'
                        ? {
                            backgroundColor: 'rgba(255, 0, 0, 0.3)', // Red
                            border: '3px solid red',
                            zIndex: 100
                        }
                        : {
                            backgroundColor: 'rgba(0, 255, 0, 0.3)', // Green
                            border: '2px solid green',
                            zIndex: 101
                        };

                    Object.assign(div.style, {
                        position: 'absolute',
                        pointerEvents: 'none',
                        left: `${left}px`,
                        top: `${top}px`,
                        width: `${width}px`,
                        height: `${height}px`,
                        ...styles
                    });
                    return div;
                };

                if (Array.isArray(paragraphCoords)) {
                    paragraphCoords.forEach(polygon => {
                        const div = createHighlight(polygon, 'section');
                        if (div) wrapper.appendChild(div);
                    });
                } 

                if (lineCoordsMap && typeof lineCoordsMap === 'object') {
                    Object.values(lineCoordsMap).forEach(polygons => {
                        if (Array.isArray(polygons)) {
                            polygons.forEach(polygon => {
                                const div = createHighlight(polygon, 'line');
                                if (div) wrapper.appendChild(div);
                            });
                        }
                    });
                }
            } catch (err) {
                // Error in highlightSection
            }
        },
        highlightTextItem: (pageNum, item) => {
            const wrapper = document.getElementById(`page-wrapper-${pageNum}`);
            if (!wrapper) {
                return;
            }
            const pageObj = pageElements[pageNum];
            if (!pageObj) {
                return;
            }

            const { viewport } = pageObj;
            wrapper.scrollIntoView({ behavior: 'smooth', block: 'center' });

            try {
                const transform = item.transform;
                if (!transform || transform.length < 6) {
                    return;
                }
                
                const x = transform[4];
                const y = transform[5];
                const w = item.width || 0;
                const h = item.height || Math.abs(transform[3]) || 12;

                const rect = [x, y, x + w, y + h];
                const rectPx = viewport.convertToViewportRectangle(rect);

                const minX = Math.min(rectPx[0], rectPx[2]);
                const minY = Math.min(rectPx[1], rectPx[3]);
                const maxX = Math.max(rectPx[0], rectPx[2]);
                const maxY = Math.max(rectPx[1], rectPx[3]);

                const div = document.createElement('div');
                div.className = 'highlight-search';
                Object.assign(div.style, {
                    position: 'absolute',
                    backgroundColor: 'rgba(255, 255, 0, 0.4)',
                    border: '2px solid rgba(255, 165, 0, 0.8)',
                    pointerEvents: 'none',
                    zIndex: 11,
                    left: `${minX}px`,
                    top: `${minY}px`,
                    width: `${Math.max(maxX - minX, 1)}px`,
                    height: `${Math.max(maxY - minY, 1)}px`,
                    borderRadius: '2px'
                });
                wrapper.appendChild(div);
            } catch (error) {
                // Error highlighting text item
            }
        },
        getPDFDoc: () => pdfDoc,
        getPageElements: () => pageElements,
        getSelectionText: () => selectionText,
        clearSelection: () => {
            setSelectionText('');
            clearSelectionBox();
        }
    }));

    const clearHighlightsInternal = () => {
        document.querySelectorAll('.highlight-overlay, .highlight-search').forEach(el => el.remove());
    };

    const clearSelectionBox = () => {
        if (dragData.current.activeBox) {
            dragData.current.activeBox.remove();
            dragData.current.activeBox = null;
        }
        document.querySelectorAll('.selection-box-manual, .highlight-selection-box').forEach(el => el.remove());
    };

    useEffect(() => {
        const loadPDF = async () => {
            setLoading(true);
            setError(null);
            try {
                if (!pdfUrl) return;
                const loadingTask = pdfjsLib.getDocument(pdfUrl);
                const doc = await loadingTask.promise;
                setPdfDoc(doc);

                // Initialize history with empty state
                const initialState = {
                    highlights: [],
                    drawings: [],
                    textAnnotations: [],
                    timestamp: Date.now()
                };
                setHistory([initialState]);
                setHistoryIndex(0);

                // Load outline/table of contents
                try {
                    const pdfOutline = await doc.getOutline();
                    setOutline(pdfOutline || []);
                } catch (err) {
                    setOutline([]);
                }

                const elements = {};
                for (let i = 1; i <= doc.numPages; i++) {
                    const page = await doc.getPage(i);
                    // Initialize with default viewport; zoom/rotation updates are handled separately.
                    const viewport = page.getViewport({ scale: initialScale, rotation: 0 });
                    elements[i] = { page, viewport };
                }
                setPageElements(elements);
                setLoading(false);
            } catch (err) {
                setError(err.message);
                setLoading(false);
            }
        };

        if (fileId) loadPDF();
    }, [fileId, pdfUrl, initialScale]); // load doc once per file

    // Recompute viewports when zoom/rotation changes (keep already-loaded page objects)
    useEffect(() => {
        if (!pdfDoc) return;
        setPageElements(prev => {
            const next = {};
            for (const [pageNum, obj] of Object.entries(prev)) {
                const page = obj?.page;
                if (!page) continue;
                next[pageNum] = {
                    page,
                    viewport: page.getViewport({ scale, rotation }),
                };
            }
            return next;
        });

        clearHighlightsInternal();
        clearSelectionBox();
        setSelectionText('');
    }, [pdfDoc, scale, rotation]);

    useEffect(() => {
        const onFsChange = () => {
            const fsEl = document.fullscreenElement;
            setIsFullscreen(Boolean(fsEl && containerRef.current && (fsEl === containerRef.current || containerRef.current.contains(fsEl))));
        };
        document.addEventListener('fullscreenchange', onFsChange);
        return () => document.removeEventListener('fullscreenchange', onFsChange);
    }, []);

    // Global mouse event listeners for drawing
    useEffect(() => {
        if (activeTool !== 'draw') return;

        const handleGlobalMouseUp = (e) => {
            if (isDrawing) {
                setIsDrawing(false);
                if (currentDrawing.length > 1) {
                    saveToHistory();
                    const newDrawing = {
                        id: `drawing-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
                        pageNum: currentDrawing[0]?.pageNum,
                        points: [...currentDrawing],
                        color: drawColor,
                        width: drawThickness
                    };
                    setDrawings(prev => [...prev, newDrawing]);

                }
                setCurrentDrawing([]);
            }
        };

        document.addEventListener('mouseup', handleGlobalMouseUp);
        return () => document.removeEventListener('mouseup', handleGlobalMouseUp);
    }, [activeTool, isDrawing, currentDrawing, drawColor, drawThickness, saveToHistory]);

    // Close tools menu when clicking outside
    useEffect(() => {
        const handleClickOutside = (e) => {
            if (toolsMenuRef.current && !toolsMenuRef.current.contains(e.target)) {
                setShowToolsMenu(false);
            }
            if (colorPickerRef.current && !colorPickerRef.current.contains(e.target)) {
                setShowColorPicker(false);
            }
            if (textColorPickerRef.current && !textColorPickerRef.current.contains(e.target)) {
                setShowTextColorPicker(false);
            }
        };
        if (showToolsMenu || showColorPicker || showTextColorPicker) {
            document.addEventListener('mousedown', handleClickOutside);
            return () => document.removeEventListener('mousedown', handleClickOutside);
        }
    }, [showToolsMenu, showColorPicker, showTextColorPicker]);

    useEffect(() => {
        const el = scrollRef.current;
        if (!el || !pdfDoc) return;

        const onScroll = () => {
            // Find the page wrapper whose center is closest to the scroll viewport center
            const wrappers = el.querySelectorAll('.page-wrapper');
            if (!wrappers.length) return;

            const viewportTop = el.scrollTop;
            const viewportCenter = viewportTop + el.clientHeight / 2;
            let bestPage = 1;
            let bestDist = Number.POSITIVE_INFINITY;

            wrappers.forEach((w) => {
                const pageNumStr = (w.id || '').replace('page-wrapper-', '');
                const pageNum = parseInt(pageNumStr, 10);
                if (!Number.isFinite(pageNum)) return;
                const center = w.offsetTop + w.offsetHeight / 2;
                const dist = Math.abs(center - viewportCenter);
                if (dist < bestDist) {
                    bestDist = dist;
                    bestPage = pageNum;
                }
            });

            setCurrentPage(bestPage);
        };

        onScroll();
        el.addEventListener('scroll', onScroll, { passive: true });
        return () => el.removeEventListener('scroll', onScroll);
    }, [pdfDoc, pageElements]);

    const scrollToPage = (pageNum) => {
        const el = document.getElementById(`page-wrapper-${pageNum}`);
        if (!el) return;
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };

    const handleDownload = async () => {
        if (!pdfUrl || !pdfDoc) return;
        
        try {
            // Check if there are any annotations to add
            const hasAnnotations = highlights.length > 0 || drawings.length > 0 || textAnnotations.length > 0;
            
            console.log('Download initiated:', {
                highlights: highlights.length,
                drawings: drawings.length,
                textAnnotations: textAnnotations.length,
                hasAnnotations
            });
            
            if (!hasAnnotations) {
                // No annotations, download original PDF directly
                console.log('No annotations found, downloading original PDF');
                const response = await fetch(pdfUrl);
                const blob = await response.blob();
                const url = URL.createObjectURL(blob);
                const link = document.createElement('a');
                link.href = url;
                link.download = `${fileId || 'document'}.pdf`;
                document.body.appendChild(link);
                link.click();
                document.body.removeChild(link);
                URL.revokeObjectURL(url);
                return;
            }
            
            console.log('Processing annotations for download...');
            
            // Import PDF-lib for PDF modification
            let PDFDocument, rgb;
            try {
                const pdfLib = await import('pdf-lib');
                PDFDocument = pdfLib.PDFDocument;
                rgb = pdfLib.rgb;
                console.log('PDF-lib imported successfully');
            } catch (importError) {
                console.error('PDF-lib import failed:', importError);
                alert('PDF annotation feature requires pdf-lib. Please install it and refresh the page.');
                // Fallback to original PDF download
                const response = await fetch(pdfUrl);
                const blob = await response.blob();
                const url = URL.createObjectURL(blob);
                const link = document.createElement('a');
                link.href = url;
                link.download = `${fileId || 'document'}.pdf`;
                document.body.appendChild(link);
                link.click();
                document.body.removeChild(link);
                URL.revokeObjectURL(url);
                return;
            }
            
            // Fetch the original PDF
            const response = await fetch(pdfUrl);
            const pdfBytes = await response.arrayBuffer();
            console.log('Original PDF fetched, size:', pdfBytes.byteLength);
            
            // Load the PDF document
            const pdfLibDoc = await PDFDocument.load(pdfBytes);
            const pages = pdfLibDoc.getPages();
            console.log('PDF loaded, pages:', pages.length);
            
            // Process each page for annotations
            for (let pageIndex = 0; pageIndex < pages.length; pageIndex++) {
                const pageNum = pageIndex + 1;
                const page = pages[pageIndex];
                const { width: pageWidth, height: pageHeight } = page.getSize();
                
                console.log(`Processing page ${pageNum}, size: ${pageWidth}x${pageHeight}`);
                
                // Get the viewport for coordinate conversion
                const pageObj = pageElements[pageNum];
                if (!pageObj) {
                    console.log(`No page object for page ${pageNum}, skipping`);
                    continue;
                }
                const { viewport } = pageObj;
                
                // Add highlights
                const pageHighlights = highlights.filter(h => String(h.pageNum) === String(pageNum));
                console.log(`Page ${pageNum} highlights:`, pageHighlights.length);
                
                pageHighlights.forEach((highlight, index) => {
                    try {
                        const rect = highlight.rect;
                        const thickness = highlight.thickness || 2;
                        
                        // Adjust coordinates for thickness expansion
                        const adjustedLeft = rect.left - thickness;
                        const adjustedTop = rect.top - thickness;
                        const adjustedWidth = rect.width + (2 * thickness);
                        const adjustedHeight = rect.height + (2 * thickness);
                        
                        // Convert viewport coordinates to PDF coordinates
                        const x = (adjustedLeft / viewport.width) * pageWidth;
                        const y = pageHeight - ((adjustedTop + adjustedHeight) / viewport.height) * pageHeight;
                        const width = (adjustedWidth / viewport.width) * pageWidth;
                        const height = (adjustedHeight / viewport.height) * pageHeight;
                        
                        // Parse highlight color
                        const colorMatch = highlight.color.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
                        if (colorMatch) {
                            const [, r, g, b, a] = colorMatch;
                            const opacity = a ? parseFloat(a) : 0.4;
                            
                            page.drawRectangle({
                                x: Math.max(0, x),
                                y: Math.max(0, y),
                                width: Math.max(1, width),
                                height: Math.max(1, height),
                                color: rgb(parseInt(r) / 255, parseInt(g) / 255, parseInt(b) / 255),
                                opacity
                            });
                            
                            console.log(`Added highlight ${index + 1} to page ${pageNum}`);
                        }
                    } catch (error) {
                        console.error(`Error adding highlight ${index + 1} to page ${pageNum}:`, error);
                    }
                });
                
                // Add text annotations
                const pageTextAnnotations = textAnnotations.filter(t => String(t.pageNum) === String(pageNum));
                console.log(`Page ${pageNum} text annotations:`, pageTextAnnotations.length);
                
                pageTextAnnotations.forEach((annotation, index) => {
                    try {
                        // Convert viewport coordinates to PDF coordinates
                        const x = (annotation.x / viewport.width) * pageWidth;
                        const y = pageHeight - (annotation.y / viewport.height) * pageHeight;
                        
                        // Parse text color
                        let textColor = rgb(0, 0, 0); // default black
                        if (annotation.color) {
                            const colorMatch = annotation.color.match(/#([0-9A-Fa-f]{6})/);
                            if (colorMatch) {
                                const hex = colorMatch[1];
                                const r = parseInt(hex.substr(0, 2), 16) / 255;
                                const g = parseInt(hex.substr(2, 2), 16) / 255;
                                const b = parseInt(hex.substr(4, 2), 16) / 255;
                                textColor = rgb(r, g, b);
                            }
                        }
                        
                        const fontSize = Math.max(8, (annotation.fontSize || 14) * (pageWidth / viewport.width) / viewport.scale);
                        
                        page.drawText(annotation.text, {
                            x: Math.max(0, x),
                            y: Math.max(0, y),
                            size: fontSize,
                            color: textColor
                        });
                        
                        console.log(`Added text annotation ${index + 1} to page ${pageNum}`);
                    } catch (error) {
                        console.error(`Error adding text annotation ${index + 1} to page ${pageNum}:`, error);
                    }
                });
                
                // Add drawings (simplified as lines)
                const pageDrawings = drawings.filter(d => String(d.pageNum) === String(pageNum));
                console.log(`Page ${pageNum} drawings:`, pageDrawings.length);
                
                pageDrawings.forEach((drawing, index) => {
                    try {
                        if (drawing.points.length < 2) return;
                        
                        // Parse drawing color
                        let drawColor = rgb(0, 0, 0); // default black
                        if (drawing.color) {
                            const colorMatch = drawing.color.match(/#([0-9A-Fa-f]{6})/);
                            if (colorMatch) {
                                const hex = colorMatch[1];
                                const r = parseInt(hex.substr(0, 2), 16) / 255;
                                const g = parseInt(hex.substr(2, 2), 16) / 255;
                                const b = parseInt(hex.substr(4, 2), 16) / 255;
                                drawColor = rgb(r, g, b);
                            }
                        }
                        
                        // Draw lines between points
                        for (let i = 0; i < drawing.points.length - 1; i++) {
                            const point1 = drawing.points[i];
                            const point2 = drawing.points[i + 1];
                            
                            const x1 = (point1.x / viewport.width) * pageWidth;
                            const y1 = pageHeight - (point1.y / viewport.height) * pageHeight;
                            const x2 = (point2.x / viewport.width) * pageWidth;
                            const y2 = pageHeight - (point2.y / viewport.height) * pageHeight;
                            
                            page.drawLine({
                                start: { x: Math.max(0, x1), y: Math.max(0, y1) },
                                end: { x: Math.max(0, x2), y: Math.max(0, y2) },
                                thickness: Math.max(1, drawing.width || 2),
                                color: drawColor
                            });
                        }
                        
                        console.log(`Added drawing ${index + 1} to page ${pageNum}`);
                    } catch (error) {
                        console.error(`Error adding drawing ${index + 1} to page ${pageNum}:`, error);
                    }
                });
            }
            
            console.log('All annotations processed, saving PDF...');
            
            // Save the modified PDF
            const modifiedPdfBytes = await pdfLibDoc.save();
            console.log('Modified PDF saved, size:', modifiedPdfBytes.byteLength);
            
            // Create download link
            const blob = new Blob([modifiedPdfBytes], { type: 'application/pdf' });
            const url = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url;
            link.download = `annotated_${fileId || 'document'}.pdf`;
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            URL.revokeObjectURL(url);
            
            console.log('Download completed successfully');
            
        } catch (error) {
            console.error('Error creating annotated PDF:', error);
            alert(`Error creating annotated PDF: ${error.message}. Downloading original PDF instead.`);
            // Fallback: download original PDF directly
            try {
                const response = await fetch(pdfUrl);
                const blob = await response.blob();
                const url = URL.createObjectURL(blob);
                const link = document.createElement('a');
                link.href = url;
                link.download = `${fileId || 'document'}.pdf`;
                document.body.appendChild(link);
                link.click();
                document.body.removeChild(link);
                URL.revokeObjectURL(url);
            } catch (fallbackError) {
                console.error('Fallback download failed:', fallbackError);
                alert('Download failed. Please try again.');
            }
        }
    };

    // const handlePrint = () => {
    //     if (!pdfUrl) return;
    //     // Printing cross-origin PDFs is best handled by opening in a new tab
    //     // (browser built-in viewer offers reliable printing).
    //     const w = window.open(pdfUrl, '_blank');
    //     if (!w) return;
    //     // Some browsers allow calling print after load; safe fallback is user uses viewer print button.
    //     setTimeout(() => {
    //         try { w.print(); } catch { /* ignore */ }
    //     }, 750);
    // };

    const handleToggleFullscreen = async () => {
        const el = containerRef.current;
        if (!el) return;
        if (document.fullscreenElement) {
            await document.exitFullscreen();
            return;
        }
        await el.requestFullscreen();
    };

    const handleOutlineClick = async (item) => {
        try {
            if (item.dest) {
                const dest = typeof item.dest === 'string' ? await pdfDoc.getDestination(item.dest) : item.dest;
                if (dest) {
                    const pageIndex = await pdfDoc.getPageIndex(dest[0]);
                    scrollToPage(pageIndex + 1);
                }
            }
        } catch (err) {
            // Error navigating to outline item
        }
    };

    const renderOutlineItems = (items, level = 0) => {
        if (!items || items.length === 0) return null;
        return (
            <div style={{ paddingLeft: level > 0 ? '16px' : '0' }}>
                {items.map((item, idx) => (
                    <div key={idx}>
                        <div
                            onClick={() => handleOutlineClick(item)}
                            style={{
                                padding: '8px 12px',
                                cursor: 'pointer',
                                fontSize: '13px',
                                color: '#333',
                                borderBottom: '1px solid #eee',
                                transition: 'background 0.2s',
                                backgroundColor: 'transparent',
                            }}
                            onMouseEnter={(e) => e.currentTarget.style.background = '#f0f0f0'}
                            onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}
                        >
                            {item.title}
                        </div>
                        {item.items && renderOutlineItems(item.items, level + 1)}
                    </div>
                ))}
            </div>
        );
    };

    const renderPageList = () => {
        if (!pdfDoc) return null;
        const pages = [];
        for (let i = 1; i <= pdfDoc.numPages; i++) {
            pages.push(i);
        }
        return (
            <div style={{ padding: '8px' }}>
                {pages.map((pageNum) => (
                    <div
                        key={pageNum}
                        onClick={() => scrollToPage(pageNum)}
                        style={{
                            marginBottom: '12px',
                            cursor: 'pointer',
                            border: currentPage === pageNum ? '2px solid #0066cc' : '1px solid #ddd',
                            borderRadius: '4px',
                            padding: '8px',
                            backgroundColor: currentPage === pageNum ? '#e6f2ff' : 'white',
                            transition: 'all 0.2s',
                            boxShadow: currentPage === pageNum ? '0 2px 8px rgba(0,102,204,0.3)' : '0 1px 3px rgba(0,0,0,0.1)',
                        }}
                        onMouseEnter={(e) => {
                            if (currentPage !== pageNum) {
                                e.currentTarget.style.boxShadow = '0 2px 8px rgba(0,0,0,0.15)';
                                e.currentTarget.style.borderColor = '#999';
                            }
                        }}
                        onMouseLeave={(e) => {
                            if (currentPage !== pageNum) {
                                e.currentTarget.style.boxShadow = '0 1px 3px rgba(0,0,0,0.1)';
                                e.currentTarget.style.borderColor = '#ddd';
                            }
                        }}
                    >
                        <PageThumbnail pageNum={pageNum} pageElements={pageElements} />
                        <div
                            style={{
                                textAlign: 'center',
                                marginTop: '6px',
                                fontSize: '12px',
                                color: currentPage === pageNum ? '#0066cc' : '#666',
                                fontWeight: currentPage === pageNum ? 'bold' : 'normal',
                            }}
                        >
                            {pageNum}
                        </div>
                    </div>
                ))}
            </div>
        );
    };

    const handleToolSelect = (tool) => {
        // If clicking the same tool, toggle color picker
        if (tool === activeTool && (tool === 'highlight' || tool === 'draw')) {
            setShowColorPicker(!showColorPicker);
            return;
        }
        
        // Set the active tool
        setActiveTool(tool);
        
        if (tool === 'highlight') {
            setIsSelectionMode(false);
            setShowToolsMenu(false);
            setShowColorPicker(true);
            if (containerRef.current) {
                containerRef.current.style.userSelect = 'none';
                containerRef.current.style.cursor = 'text';
            }

        } else if (tool === 'draw') {
            setIsSelectionMode(false);
            setShowToolsMenu(false);
            setShowColorPicker(true);
            if (containerRef.current) {
                containerRef.current.style.userSelect = 'none';
                containerRef.current.style.cursor = 'url("data:image/svg+xml;utf8,<svg xmlns=\'http://www.w3.org/2000/svg\' width=\'20\' height=\'20\' viewBox=\'0 0 20 20\'><path d=\'M2 18L6 14L10 18L6 22L2 18Z\' stroke=\'%23000\' stroke-width=\'1.5\' fill=\'none\'/><path d=\'M6 14L14 6L16 8L8 16L6 14Z\' stroke=\'%23000\' stroke-width=\'1.5\' fill=\'none\'/><circle cx=\'15\' cy=\'5\' r=\'1.5\' fill=\'%23000\'/></svg>") 10 10, crosshair';
            }

        } else if (tool === 'erase') {
            setIsSelectionMode(false);
            setShowToolsMenu(false);
            setShowColorPicker(false);
            if (containerRef.current) {
                containerRef.current.style.userSelect = 'none';
                containerRef.current.style.cursor = 'url("data:image/svg+xml;utf8,<svg xmlns=\'http://www.w3.org/2000/svg\' width=\'20\' height=\'20\' viewBox=\'0 0 20 20\'><path d=\'M4 12L8 8L12 12L8 16L4 12Z\' stroke=\'%23000\' stroke-width=\'1.5\' fill=\'none\'/><path d=\'M8 8L12 4L16 8L12 12L8 8Z\' stroke=\'%23000\' stroke-width=\'1.5\' fill=\'none\'/><line x1=\'10\' y1=\'14\' x2=\'16\' y2=\'14\' stroke=\'%23000\' stroke-width=\'1.5\'/></svg>") 10 10, crosshair';
            }

        } else if (tool === 'text') {
            setIsSelectionMode(false);
            setShowToolsMenu(false);
            setShowColorPicker(false);
            if (containerRef.current) {
                containerRef.current.style.userSelect = 'none';
                containerRef.current.style.cursor = 'text';
            }

        } else if (tool === 'read') {
            setShowToolsMenu(false);
            setShowColorPicker(false);
            if (containerRef.current) {
                containerRef.current.style.userSelect = 'auto';
                containerRef.current.style.cursor = 'default';
            }
            handleReadAloud();
        } else {
            // Reset to default state for any other tool or null
            setIsSelectionMode(false);
            setShowToolsMenu(false);
            setShowColorPicker(false);
            if (containerRef.current) {
                containerRef.current.style.userSelect = 'auto';
                containerRef.current.style.cursor = 'default';
            }
        }
    };

    const addHighlight = (pageNum, rect, text) => {
        saveToHistory();
        const newHighlight = {
            id: `highlight-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
            pageNum,
            rect,
            text,
            color: highlightColor,
            thickness: highlightThickness
        };
        setHighlights(prev => [...prev, newHighlight]);
    };

    const handleDrawStart = (e, pageNum) => {
        if (activeTool !== 'draw') return;
        setIsDrawing(true);
        const wrapper = e.currentTarget;
        const rect = wrapper.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;
        setCurrentDrawing([{ x, y, pageNum: String(pageNum) }]); // Ensure pageNum is string

    };

    const handleDrawMove = (e, pageNum) => {
        if (!isDrawing || activeTool !== 'draw') return;
        const wrapper = e.currentTarget;
        const rect = wrapper.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;
        setCurrentDrawing(prev => [...prev, { x, y, pageNum: String(pageNum) }]); // Ensure pageNum is string
    };

    const handleDrawEnd = (e, pageNum) => {
        if (!isDrawing || activeTool !== 'draw') return;
        setIsDrawing(false);
        if (currentDrawing.length > 1) {
            saveToHistory();
            const newDrawing = {
                id: `drawing-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
                pageNum: String(pageNum), // Ensure pageNum is stored as string
                points: [...currentDrawing],
                color: drawColor,
                width: drawThickness
            };
            setDrawings(prev => [...prev, newDrawing]);

        }
        setCurrentDrawing([]);
    };

    const handleErase = (e, pageNum) => {
        if (activeTool !== 'erase') return;
        const wrapper = e.currentTarget;
        const rect = wrapper.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;
        const eraseRadius = 15; // Erase area radius

        // Check if anything will be erased before saving to history
        const highlightsToErase = highlights.filter(h => {
            if (String(h.pageNum) !== String(pageNum)) return false;
            const hr = h.rect;
            return (x >= hr.left - eraseRadius && 
                   x <= hr.left + hr.width + eraseRadius && 
                   y >= hr.top - eraseRadius && 
                   y <= hr.top + hr.height + eraseRadius);
        });

        const drawingsToErase = drawings.filter(d => {
            if (String(d.pageNum) !== String(pageNum)) return false;
            return d.points.some(p => {
                const distance = Math.sqrt(Math.pow(p.x - x, 2) + Math.pow(p.y - y, 2));
                return distance <= eraseRadius;
            });
        });

        const textAnnotationsToErase = textAnnotations.filter(t => {
            if (String(t.pageNum) !== String(pageNum)) return false;
            const distance = Math.sqrt(Math.pow(t.x - x, 2) + Math.pow(t.y - y, 2));
            return distance <= eraseRadius;
        });

        // Only save to history if something will actually be erased
        if (highlightsToErase.length > 0 || drawingsToErase.length > 0 || textAnnotationsToErase.length > 0) {
            saveToHistory();
        }

        // Erase highlights
        setHighlights(prev => prev.filter(h => {
            if (String(h.pageNum) !== String(pageNum)) return true;
            const hr = h.rect;
            // Check if click is within highlight bounds
            return !(x >= hr.left - eraseRadius && 
                    x <= hr.left + hr.width + eraseRadius && 
                    y >= hr.top - eraseRadius && 
                    y <= hr.top + hr.height + eraseRadius);
        }));

        // Erase drawings
        setDrawings(prev => prev.filter(d => {
            if (String(d.pageNum) !== String(pageNum)) return true;
            // Check if click is near any point in the drawing
            const isNear = d.points.some(p => {
                const distance = Math.sqrt(Math.pow(p.x - x, 2) + Math.pow(p.y - y, 2));
                return distance <= eraseRadius;
            });
            return !isNear;
        }));

        // Erase text annotations
        setTextAnnotations(prev => prev.filter(t => {
            if (String(t.pageNum) !== String(pageNum)) return true;
            const distance = Math.sqrt(Math.pow(t.x - x, 2) + Math.pow(t.y - y, 2));
            return distance > eraseRadius;
        }));
    };

    const handleAddText = (e, pageNum) => {
        if (activeTool !== 'text') return;
        const wrapper = e.currentTarget;
        const rect = wrapper.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;

        // Close any existing text input
        if (activeTextInput) {
            setActiveTextInput(null);
        }

        // Create new text input at clicked position
        setActiveTextInput({
            pageNum,
            x,
            y,
            text: ''
        });
    };

    const handleTextInputSubmit = (text) => {
        if (activeTextInput && text && text.trim()) {
            saveToHistory();
            const newAnnotation = {
                id: `text-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
                pageNum: activeTextInput.pageNum,
                x: activeTextInput.x,
                y: activeTextInput.y,
                text: text.trim(),
                color: textColor,
                fontSize: textSize,
                underline: textUnderline,
                strikethrough: textStrikethrough
            };
            setTextAnnotations(prev => [...prev, newAnnotation]);
        }
        setActiveTextInput(null);
        setShowTextColorPicker(false);
        setTextUnderline(false);
        setTextStrikethrough(false);
    };

    const handleTextInputCancel = () => {
        setActiveTextInput(null);
        setShowTextColorPicker(false);
        setTextUnderline(false);
        setTextStrikethrough(false);
    };

    const handleReadAloud = async () => {
        if (!pdfDoc) return;

        // If currently reading, stop it
        if (isReading) {
            window.speechSynthesis.cancel();
            // Add a small delay to ensure speech synthesis is fully stopped
            setTimeout(() => {
                setIsReading(false);
                speechSynthesisRef.current = null;
            }, 100);
            return;
        }

        try {
            // Ensure speech synthesis is completely stopped before starting
            window.speechSynthesis.cancel();
            
            setIsReading(true);
            let fullText = '';

            for (let i = 1; i <= pdfDoc.numPages; i++) {
                const page = await pdfDoc.getPage(i);
                const textContent = await page.getTextContent();
                const pageText = textContent.items.map(item => item.str).join(' ');
                fullText += pageText + ' ';
            }

            if ('speechSynthesis' in window) {
                const utterance = new SpeechSynthesisUtterance(fullText);
                utterance.rate = 1.0;
                utterance.pitch = 1.0;
                utterance.volume = 1.0;
                
                utterance.onend = () => {
                    setIsReading(false);
                    speechSynthesisRef.current = null;
                };

                utterance.onerror = (event) => {
                    setIsReading(false);
                    speechSynthesisRef.current = null;
                    // Only show alert for actual errors, not cancellations
                    if (event.error !== 'canceled' && event.error !== 'interrupted') {
                        alert('Error reading PDF text');
                    }
                };

                speechSynthesisRef.current = utterance;
                
                // Add a small delay before starting to ensure clean state
                setTimeout(() => {
                    if (speechSynthesisRef.current) {
                        window.speechSynthesis.speak(speechSynthesisRef.current);
                    }
                }, 100);
            } else {
                alert('Text-to-speech is not supported in your browser');
                setIsReading(false);
            }
        } catch (error) {
            alert('Error reading PDF text');
            setIsReading(false);
        }
    };

    const renderPages = () => {
        return Object.keys(pageElements).map(pageNum => {
            const { viewport } = pageElements[pageNum];
            
            return (
                <div
                    key={pageNum}
                    id={`page-wrapper-${pageNum}`}
                    className="page-wrapper"
                    style={{
                        position: 'relative',
                        marginBottom: '20px',
                        boxShadow: '0 4px 8px rgba(0, 0, 0, 0.3)',
                        display: 'inline-block',
                        backgroundColor: 'white',
                        width: `${viewport.width}px`,
                        height: `${viewport.height}px`,
                        transform: 'none',
                        cursor: activeTool === 'draw' ? 'url("data:image/svg+xml;utf8,<svg xmlns=\'http://www.w3.org/2000/svg\' width=\'20\' height=\'20\' viewBox=\'0 0 20 20\'><path d=\'M2 18L6 14L10 18L6 22L2 18Z\' stroke=\'%23000\' stroke-width=\'1.5\' fill=\'none\'/><path d=\'M6 14L14 6L16 8L8 16L6 14Z\' stroke=\'%23000\' stroke-width=\'1.5\' fill=\'none\'/><circle cx=\'15\' cy=\'5\' r=\'1.5\' fill=\'%23000\'/></svg>") 10 10, crosshair' : 
                               activeTool === 'erase' ? 'url("data:image/svg+xml;utf8,<svg xmlns=\'http://www.w3.org/2000/svg\' width=\'20\' height=\'20\' viewBox=\'0 0 20 20\'><path d=\'M4 12L8 8L12 12L8 16L4 12Z\' stroke=\'%23000\' stroke-width=\'1.5\' fill=\'none\'/><path d=\'M8 8L12 4L16 8L12 12L8 8Z\' stroke=\'%23000\' stroke-width=\'1.5\' fill=\'none\'/><line x1=\'10\' y1=\'14\' x2=\'16\' y2=\'14\' stroke=\'%23000\' stroke-width=\'1.5\'/></svg>") 10 10, crosshair' : 
                               activeTool === 'text' ? 'text' : 
                               activeTool === 'highlight' ? 'text' : 'default',
                        userSelect: activeTool === 'draw' || activeTool === 'erase' || activeTool === 'highlight' ? 'none' : 'auto'
                    }}
                    onMouseDown={(e) => handleMouseDown(e, pageNum)}
                    onMouseMove={(e) => handleMouseMove(e, pageNum)}
                    onMouseUp={(e) => handleMouseUp(e, pageNum)}
                    onMouseLeave={(e) => {
                        if (activeTool === 'draw' && isDrawing) {
                            handleDrawEnd(e, pageNum);
                        }
                    }}
                >
                    <Canvas pageNum={pageNum} pageElements={pageElements} />
                    
                    {highlights.filter(h => String(h.pageNum) === String(pageNum)).map((highlight, index) => (
                        <div
                            key={`highlight-${pageNum}-${highlight.id}-${index}`}
                            style={{
                                position: 'absolute',
                                left: `${highlight.rect.left - (highlight.thickness || 2)}px`,
                                top: `${highlight.rect.top - (highlight.thickness || 2)}px`,
                                width: `${highlight.rect.width + 2 * (highlight.thickness || 2)}px`,
                                height: `${highlight.rect.height + 2 * (highlight.thickness || 2)}px`,
                                backgroundColor: highlight.color,
                                pointerEvents: 'none',
                                zIndex: 5,
                                borderRadius: '2px'
                            }}
                        />
                    ))}

                    {drawings.filter(d => String(d.pageNum) === String(pageNum)).map((drawing, index) => (
                        <svg
                            key={`drawing-${pageNum}-${drawing.id}-${index}`}
                            style={{
                                position: 'absolute',
                                top: 0,
                                left: 0,
                                width: '100%',
                                height: '100%',
                                pointerEvents: 'none',
                                zIndex: 6,
                            }}
                        >
                            <polyline
                                points={drawing.points.map(p => `${p.x},${p.y}`).join(' ')}
                                stroke={drawing.color}
                                strokeWidth={drawing.width}
                                fill="none"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                            />
                        </svg>
                    ))}

                    {isDrawing && currentDrawing.length > 0 && String(currentDrawing[0].pageNum) === String(pageNum) && (
                        <svg
                            key={`current-drawing-${pageNum}`}
                            style={{
                                position: 'absolute',
                                top: 0,
                                left: 0,
                                width: '100%',
                                height: '100%',
                                pointerEvents: 'none',
                                zIndex: 7,
                            }}
                        >
                            <polyline
                                points={currentDrawing.map(p => `${p.x},${p.y}`).join(' ')}
                                stroke={drawColor}
                                strokeWidth={drawThickness}
                                fill="none"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                            />
                        </svg>
                    )}

                    {textAnnotations.filter(t => String(t.pageNum) === String(pageNum)).map((annotation, index) => (
                        <div
                            key={`text-${pageNum}-${annotation.id}-${index}`}
                            style={{
                                position: 'absolute',
                                left: `${annotation.x}px`,
                                top: `${annotation.y}px`,
                                color: annotation.color,
                                fontSize: `${annotation.fontSize}px`,
                                fontWeight: 'bold',
                                pointerEvents: 'none',
                                zIndex: 8,
                                backgroundColor: 'rgba(255, 255, 255, 0.8)',
                                padding: '2px 4px',
                                borderRadius: '2px',
                                textDecoration: `${annotation.underline ? 'underline' : ''} ${annotation.strikethrough ? 'line-through' : ''}`.trim() || 'none',
                            }}
                        >
                            {annotation.text}
                        </div>
                    ))}

                    {/* Inline Text Input */}
                    {activeTextInput && String(activeTextInput.pageNum) === String(pageNum) && (
                        <div
                            style={{
                                position: 'absolute',
                                left: `${activeTextInput.x}px`,
                                top: `${activeTextInput.y - 60}px`, // Position toolbar above input
                                zIndex: 100,
                            }}
                            onMouseDown={(e) => e.stopPropagation()}
                            onClick={(e) => e.stopPropagation()}
                        >
                            {/* Text Formatting Toolbar */}
                            <div
                                style={{
                                    backgroundColor: 'white',
                                    border: '1px solid #ccc',
                                    borderRadius: '6px',
                                    padding: '8px',
                                    boxShadow: '0 2px 12px rgba(0,0,0,0.15)',
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '8px',
                                    marginBottom: '4px',
                                    minWidth: '300px',
                                }}
                                onMouseDown={(e) => e.stopPropagation()}
                                onClick={(e) => e.stopPropagation()}
                            >
                                {/* Color Picker Button */}
                                <div style={{ position: 'relative' }}>
                                    <button
                                        type="button"
                                        onClick={() => setShowTextColorPicker(!showTextColorPicker)}
                                        style={{
                                            width: '32px',
                                            height: '28px',
                                            border: '1px solid #ccc',
                                            borderRadius: '4px',
                                            backgroundColor: 'white',
                                            cursor: 'pointer',
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            position: 'relative',
                                        }}
                                        title="Text Color"
                                    >
                                        <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                                            <path d="M3 12L8 2L13 12H3Z" stroke="currentColor" strokeWidth="1.5" fill="none"/>
                                            <rect x="6" y="13" width="4" height="2" fill={textColor}/>
                                        </svg>
                                        <svg width="8" height="4" viewBox="0 0 8 4" style={{ position: 'absolute', right: '2px', bottom: '2px' }}>
                                            <path d="M1 1L4 3L7 1" stroke="#666" strokeWidth="1" fill="none"/>
                                        </svg>
                                    </button>
                                    
                                    {/* Color Picker Dropdown */}
                                    {showTextColorPicker && (
                                        <div
                                            ref={textColorPickerRef}
                                            style={{
                                                position: 'absolute',
                                                top: '100%',
                                                left: 0,
                                                marginTop: '4px',
                                                backgroundColor: 'white',
                                                border: '1px solid #ccc',
                                                borderRadius: '6px',
                                                padding: '8px',
                                                boxShadow: '0 4px 12px rgba(0,0,0,0.15)',
                                                zIndex: 1000,
                                                display: 'grid',
                                                gridTemplateColumns: 'repeat(2, 1fr)',
                                                gap: '6px',
                                                minWidth: '80px',
                                            }}
                                        >
                                            {[
                                                { color: '#FF0000', name: 'Red' },
                                                { color: '#00AA00', name: 'Green' },
                                                { color: '#0066CC', name: 'Blue' },
                                                { color: '#000000', name: 'Black' },
                                            ].map((item, idx) => (
                                                <div
                                                    key={idx}
                                                    onClick={() => {
                                                        setTextColor(item.color);
                                                        setShowTextColorPicker(false);
                                                    }}
                                                    style={{
                                                        width: '32px',
                                                        height: '32px',
                                                        borderRadius: '50%',
                                                        backgroundColor: item.color,
                                                        border: textColor === item.color ? '3px solid #333' : '2px solid #ddd',
                                                        cursor: 'pointer',
                                                        transition: 'all 0.2s',
                                                    }}
                                                    title={item.name}
                                                />
                                            ))}
                                        </div>
                                    )}
                                </div>

                                {/* Font Size Decrease */}
                                <button
                                    type="button"
                                    onClick={() => setTextSize(prev => Math.max(8, prev - 2))}
                                    style={{
                                        width: '28px',
                                        height: '28px',
                                        border: '1px solid #ccc',
                                        borderRadius: '4px',
                                        backgroundColor: 'white',
                                        cursor: 'pointer',
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        fontSize: '12px',
                                        fontWeight: 'bold',
                                    }}
                                    title="Decrease Font Size"
                                >
                                    A⁻
                                </button>

                                {/* Font Size Increase */}
                                <button
                                    type="button"
                                    onClick={() => setTextSize(prev => Math.min(32, prev + 2))}
                                    style={{
                                        width: '28px',
                                        height: '28px',
                                        border: '1px solid #ccc',
                                        borderRadius: '4px',
                                        backgroundColor: 'white',
                                        cursor: 'pointer',
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        fontSize: '14px',
                                        fontWeight: 'bold',
                                    }}
                                    title="Increase Font Size"
                                >
                                    A⁺
                                </button>

                                {/* Underline Toggle */}
                                <button
                                    type="button"
                                    onClick={() => setTextUnderline(!textUnderline)}
                                    style={{
                                        width: '28px',
                                        height: '28px',
                                        border: '1px solid #ccc',
                                        borderRadius: '4px',
                                        backgroundColor: textUnderline ? '#e6f2ff' : 'white',
                                        cursor: 'pointer',
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        fontSize: '14px',
                                        fontWeight: 'bold',
                                        textDecoration: 'underline',
                                        color: textUnderline ? '#0066cc' : '#333'
                                    }}
                                    title="Underline"
                                >
                                    U
                                </button>

                                {/* Strikethrough Toggle */}
                                <button
                                    type="button"
                                    onClick={() => setTextStrikethrough(!textStrikethrough)}
                                    style={{
                                        width: '28px',
                                        height: '28px',
                                        border: '1px solid #ccc',
                                        borderRadius: '4px',
                                        backgroundColor: textStrikethrough ? '#e6f2ff' : 'white',
                                        cursor: 'pointer',
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        fontSize: '14px',
                                        fontWeight: 'bold',
                                        textDecoration: 'line-through',
                                        color: textStrikethrough ? '#0066cc' : '#333'
                                    }}
                                    title="Strikethrough"
                                >
                                    S
                                </button>

                                {/* Delete Button */}
                                <button
                                    type="button"
                                    onClick={handleTextInputCancel}
                                    style={{
                                        width: '28px',
                                        height: '28px',
                                        border: '1px solid #ccc',
                                        borderRadius: '4px',
                                        backgroundColor: 'white',
                                        cursor: 'pointer',
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        color: '#666',
                                    }}
                                    title="Delete"
                                >
                                    <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
                                        <path d="M6.5 1h3a.5.5 0 0 1 .5.5v1H6v-1a.5.5 0 0 1 .5-.5ZM11 2.5v-1A1.5 1.5 0 0 0 9.5 0h-3A1.5 1.5 0 0 0 5 1.5v1H2.5a.5.5 0 0 0 0 1h.538l.853 10.66A2 2 0 0 0 5.883 16h4.234a2 2 0 0 0 1.992-1.84L12.962 3.5H13.5a.5.5 0 0 0 0-1H11Zm1.958 1-.846 10.58a1 1 0 0 1-.997.92H5.883a1 1 0 0 1-.997-.92L3.042 3.5h9.916Zm-7.487 1a.5.5 0 0 1 .528.47l.5 8.5a.5.5 0 0 1-.998.06L5 5.03a.5.5 0 0 1 .47-.53Zm5.058 0a.5.5 0 0 1 .47.53l-.5 8.5a.5.5 0 1 1-.998-.06l.5-8.5a.5.5 0 0 1 .528-.47ZM8 4.5a.5.5 0 0 1 .5.5v8.5a.5.5 0 0 1-1 0V5a.5.5 0 0 1 .5-.5Z"/>
                                    </svg>
                                </button>
                            </div>

                            {/* Text Input Box */}
                            <div
                                style={{
                                    backgroundColor: 'white',
                                    border: '2px dashed #0066cc',
                                    borderRadius: '4px',
                                    padding: '8px',
                                    minWidth: '200px',
                                    minHeight: '40px',
                                }}
                                onMouseDown={(e) => e.stopPropagation()}
                                onClick={(e) => e.stopPropagation()}
                            >
                                <input
                                    ref={textInputRef}
                                    type="text"
                                    autoFocus
                                    placeholder="Start typing here..."
                                    style={{
                                        border: 'none',
                                        outline: 'none',
                                        fontSize: `${textSize}px`,
                                        width: '100%',
                                        backgroundColor: 'transparent',
                                        color: textColor,
                                        fontWeight: 'normal',
                                        textDecoration: `${textUnderline ? 'underline' : ''} ${textStrikethrough ? 'line-through' : ''}`.trim() || 'none',
                                    }}
                                    onKeyDown={(e) => {
                                        if (e.key === 'Enter') {
                                            handleTextInputSubmit(e.target.value);
                                        } else if (e.key === 'Escape') {
                                            handleTextInputCancel();
                                        }
                                    }}
                                    onMouseDown={(e) => e.stopPropagation()}
                                    onClick={(e) => e.stopPropagation()}
                                />
                            </div>
                        </div>
                    )}
                </div>
            );
        });
    };

    const handleMouseDown = (e, pageNum) => {
        if (activeTool === 'draw') {
            e.preventDefault();
            handleDrawStart(e, pageNum);
            return;
        }
        if (activeTool === 'erase') {
            handleErase(e, pageNum);
            return;
        }
        if (activeTool === 'text') {
            handleAddText(e, pageNum);
            return;
        }
        if (activeTool === 'highlight') {
            e.preventDefault();
            const wrapper = e.currentTarget;
            const rect = wrapper.getBoundingClientRect();
            
            clearSelectionBox();
            
            const startX = e.clientX - rect.left;
            const startY = e.clientY - rect.top;
            
            const activeBox = document.createElement('div');
            activeBox.className = 'highlight-selection-box';
            Object.assign(activeBox.style, {
                border: `2px dashed ${highlightColor.replace('0.4)', '0.8)')}`,
                backgroundColor: highlightColor,
                position: 'absolute',
                zIndex: 20,
                left: `${startX}px`,
                top: `${startY}px`,
                width: '0px',
                height: '0px',
                pointerEvents: 'none',
                borderRadius: '2px',
                opacity: '0.7'
            });
            wrapper.appendChild(activeBox);
            
            dragData.current = { isDragging: true, startX, startY, activeBox, pageNum, isHighlighting: true };
            return;
        }
        if (!isSelectionMode) return;
        
        e.preventDefault();
        const wrapper = e.currentTarget;
        const rect = wrapper.getBoundingClientRect();

        clearSelectionBox();

        const startX = e.clientX - rect.left;
        const startY = e.clientY - rect.top;

        const activeBox = document.createElement('div');
        activeBox.className = 'selection-box-manual';
        Object.assign(activeBox.style, {
            border: '2px dashed rgba(0, 102, 204, 0.8)',
            backgroundColor: 'rgba(255, 68, 68, 0.15)',
            position: 'absolute',
            zIndex: 20,
            left: `${startX}px`,
            top: `${startY}px`,
            width: '0px',
            height: '0px',
            pointerEvents: 'none',
            borderRadius: '2px',
            boxShadow: '0 0 0 1px rgba(255, 255, 255, 0.5)'
        });
        wrapper.appendChild(activeBox);

        dragData.current = { isDragging: true, startX, startY, activeBox, pageNum };
    };

    const handleMouseMove = (e, pageNum) => {
        if (activeTool === 'draw' && isDrawing) {
            e.preventDefault();
            handleDrawMove(e, pageNum);
            return;
        }
        if (activeTool === 'highlight' && dragData.current.isDragging && dragData.current.isHighlighting) {
            e.preventDefault();
            const wrapper = e.currentTarget;
            const rect = wrapper.getBoundingClientRect();
            const currentX = e.clientX - rect.left;
            const currentY = e.clientY - rect.top;
            
            const { startX, startY, activeBox } = dragData.current;
            const width = Math.abs(currentX - startX);
            const height = Math.abs(currentY - startY);
            const left = Math.min(startX, currentX);
            const top = Math.min(startY, currentY);
            
            activeBox.style.width = `${width}px`;
            activeBox.style.height = `${height}px`;
            activeBox.style.left = `${left}px`;
            activeBox.style.top = `${top}px`;
            return;
        }
        if (!dragData.current.isDragging || !isSelectionMode || !dragData.current.activeBox) return;

        e.preventDefault();
        const wrapper = e.currentTarget;
        const rect = wrapper.getBoundingClientRect();
        const currentX = e.clientX - rect.left;
        const currentY = e.clientY - rect.top;

        const { startX, startY, activeBox } = dragData.current;
        const width = Math.abs(currentX - startX);
        const height = Math.abs(currentY - startY);
        const left = Math.min(startX, currentX);
        const top = Math.min(startY, currentY);

        activeBox.style.width = `${width}px`;
        activeBox.style.height = `${height}px`;
        activeBox.style.left = `${left}px`;
        activeBox.style.top = `${top}px`;
    };

    const handleMouseUp = (e, pageNum) => {
        if (activeTool === 'draw' && isDrawing) {
            e.preventDefault();
            handleDrawEnd(e, pageNum);
            return;
        }
        
        if (activeTool === 'highlight' && dragData.current.isDragging && dragData.current.isHighlighting) {
            e.preventDefault();
            const { activeBox } = dragData.current;
            if (!activeBox) return;
            
            const boxRect = {
                left: parseFloat(activeBox.style.left),
                top: parseFloat(activeBox.style.top),
                width: parseFloat(activeBox.style.width),
                height: parseFloat(activeBox.style.height)
            };
            
            if (boxRect.width > 5 && boxRect.height > 5) {
                // Create highlight directly with the selected area
                addHighlight(pageNum, boxRect, 'Selected area');
            }
            
            // Clean up
            activeBox.remove();
            dragData.current = { isDragging: false, startX: 0, startY: 0, activeBox: null, isHighlighting: false };
            return;
        }
        
        if (!dragData.current.isDragging || !isSelectionMode) return;
        
        e.preventDefault();
        dragData.current.isDragging = false;

        const { activeBox } = dragData.current;
        if (!activeBox) return;

        const boxRect = {
            left: parseFloat(activeBox.style.left),
            top: parseFloat(activeBox.style.top),
            width: parseFloat(activeBox.style.width),
            height: parseFloat(activeBox.style.height)
        };

        if (boxRect.width < 5 || boxRect.height < 5) {
            clearSelectionBox();
            return;
        }

        extractTextFromBox(pageNum, boxRect);
    };

    const extractTextFromBox = async (pageNum, boxRect) => {
        const pageObj = pageElements[pageNum];
        if (!pageObj) {
            return;
        }

        const { page, viewport } = pageObj;
        try {
            const textContent = await page.getTextContent();
            const items = textContent.items;

            let extractedChars = [];

            items.forEach(item => {
                if (!item.transform || !item.width || !item.str) return;
                
                const tx = item.transform;
                const pdfX = tx[4];
                const pdfY = tx[5];
                const pdfW = item.width;
                const pdfH = item.height || Math.abs(tx[3]) || 12;
                const text = item.str;
                const charCount = text.length;

                // Calculate approximate width per character
                const charWidth = pdfW / charCount;

                // Process each character individually
                for (let i = 0; i < charCount; i++) {
                    const char = text[i];
                    const charPdfX = pdfX + (i * charWidth);
                    
                    const rectPdf = [charPdfX, pdfY, charPdfX + charWidth, pdfY + pdfH];
                    const rectPx = viewport.convertToViewportRectangle(rectPdf);

                    const charLeft = Math.min(rectPx[0], rectPx[2]);
                    const charRight = Math.max(rectPx[0], rectPx[2]);
                    const charTop = Math.min(rectPx[1], rectPx[3]);
                    const charBottom = Math.max(rectPx[1], rectPx[3]);

                    const boxLeft = boxRect.left;
                    const boxRight = boxRect.left + boxRect.width;
                    const boxTop = boxRect.top;
                    const boxBottom = boxRect.top + boxRect.height;

                    // Check for intersection
                    const tolerance = 1;
                    const intersect = !(charRight < boxLeft - tolerance || 
                                      charLeft > boxRight + tolerance ||
                                      charBottom < boxTop - tolerance || 
                                      charTop > boxBottom + tolerance);

                    if (intersect) {
                        extractedChars.push({
                            char: char,
                            x: charLeft,
                            y: charTop
                        });
                    }
                }
            });

            // Sort by position (top to bottom, left to right)
            extractedChars.sort((a, b) => {
                const yDiff = a.y - b.y;
                if (Math.abs(yDiff) > 5) return yDiff; // Different lines
                return a.x - b.x; // Same line, sort by x
            });

            const finalText = extractedChars.map(item => item.char).join('').trim();
            setSelectionText(finalText);
        } catch (error) {
            setSelectionText('Error extracting text. Please try again.');
        }
    };

    if (loading) return <div style={{ color: 'white', textAlign: 'center', padding: '20px' }}>Loading PDF...</div>;
    if (error) return <div style={{ color: 'red', textAlign: 'center', padding: '20px' }}>Error: {error}</div>;

    return (
        <div
            ref={containerRef}
            id="pdfViewer"
            style={{
                height: '100%',
                backgroundColor: 'white',
                position: mode === 'standard' ? 'absolute' : 'relative',
                display: 'flex',
                flexDirection: 'column',
                transform: 'none',
                width: '100%',
                top: 0,
                left: 0,
                zIndex: mode === 'standard' && isSelectionMode ? 2 : (mode === 'standard' ? 0 : 1)
            }}
        >
            {/* Toolbar (similar to the browser PDF viewer controls) */}
            <div
                style={{
                    display: mode === 'standard' && !isSelectionMode ? 'none' : 'flex',
                    alignItems: 'center',
                    justifyContent: isFullscreen ? 'flex-end' : 'space-between',
                    gap: '8px',
                    padding: '12px 16px',
                    background: '#f9fafb',
                    color: '#000',
                    borderBottom: '1px solid rgba(0,0,0,0.1)',
                    flexShrink: 0,
                }}
            >
                {/* Left section - Contents and Tools - Hidden in fullscreen */}
                {!isFullscreen && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    {/* Contents Icon */}
                    <button
                        type="button"
                        onClick={() => setShowContents(!showContents)}
                        style={{
                            appearance: 'none',
                            border: 'none',
                            background: showContents ? 'rgba(0,0,0,0.15)' : 'transparent',
                            color: '#000',
                            cursor: 'pointer',
                            fontSize: '16px',
                            padding: '4px 8px',
                            lineHeight: 1
                        }}
                        title="Table of Contents"
                    >
                        ☰
                    </button>

                    {/* Tools Menu */}
                    <div style={{ position: 'relative' }} ref={toolsMenuRef}>
                        <button
                            type="button"
                            onClick={() => setShowToolsMenu(!showToolsMenu)}
                            style={{
                                appearance: 'none',
                                border: 'none',
                                background: showToolsMenu ? 'rgba(0,0,0,0.15)' : 'transparent',
                                color: '#000',
                                cursor: 'pointer',
                                fontSize: '16px',
                                padding: '4px 8px',
                                lineHeight: 1,
                                display: showColorPicker ? 'none' : 'block'
                            }}
                            title="Tools"
                        >
                            ⋯
                        </button>
                        {showToolsMenu && !showColorPicker && (
                            <div
                                style={{
                                    position: 'absolute',
                                    top: '100%',
                                    left: 0,
                                    marginTop: '4px',
                                    background: 'white',
                                    border: '1px solid rgba(0,0,0,0.15)',
                                    borderRadius: '6px',
                                    boxShadow: '0 4px 12px rgba(0,0,0,0.15)',
                                    zIndex: 1000,
                                    minWidth: '160px',
                                }}
                            >
                                <div
                                    onClick={() => handleToolSelect('highlight')}
                                    style={{
                                        padding: '10px 16px',
                                        cursor: 'pointer',
                                        fontSize: '13px',
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: '10px',
                                        borderBottom: '1px solid #eee',
                                        backgroundColor: activeTool === 'highlight' ? '#e6f2ff' : 'white',
                                        border: activeTool === 'highlight' ? '1px solid #0066cc' : 'none',
                                    }}
                                    onMouseEnter={(e) => {
                                        if (activeTool !== 'highlight') {
                                            e.currentTarget.style.background = '#f0f0f0';
                                        }
                                    }}
                                    onMouseLeave={(e) => {
                                        if (activeTool !== 'highlight') {
                                            e.currentTarget.style.background = 'white';
                                        } else {
                                            e.currentTarget.style.background = '#e6f2ff';
                                        }
                                    }}
                                >
                                    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" style={{ flexShrink: 0 }}>
                                        <path d="M3 12L8 2L13 12H3Z" stroke={activeTool === 'highlight' ? '#0066cc' : 'currentColor'} strokeWidth="1.5" fill="none"/>
                                        <rect x="6" y="13" width="4" height="2" fill={activeTool === 'highlight' ? '#0066cc' : 'currentColor'}/>
                                    </svg>
                                    <span style={{ color: activeTool === 'highlight' ? '#0066cc' : 'inherit', fontWeight: activeTool === 'highlight' ? 'bold' : 'normal' }}>Highlight</span>
                                    {activeTool === 'highlight' && (
                                        <div
                                            style={{
                                                width: '12px',
                                                height: '12px',
                                                borderRadius: '50%',
                                                backgroundColor: highlightColor,
                                                border: '1px solid #ccc',
                                                marginLeft: 'auto'
                                            }}
                                            title={`Current color: ${highlightColor}`}
                                        />
                                    )}
                                </div>
                                <div
                                    onClick={() => handleToolSelect('draw')}
                                    style={{
                                        padding: '10px 16px',
                                        cursor: 'pointer',
                                        fontSize: '13px',
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: '10px',
                                        borderBottom: '1px solid #eee',
                                        backgroundColor: activeTool === 'draw' ? '#e6f2ff' : 'white',
                                        border: activeTool === 'draw' ? '1px solid #0066cc' : 'none',
                                    }}
                                    onMouseEnter={(e) => {
                                        if (activeTool !== 'draw') {
                                            e.currentTarget.style.background = '#f0f0f0';
                                        }
                                    }}
                                    onMouseLeave={(e) => {
                                        if (activeTool !== 'draw') {
                                            e.currentTarget.style.background = 'white';
                                        } else {
                                            e.currentTarget.style.background = '#e6f2ff';
                                        }
                                    }}
                                >
                                    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" style={{ flexShrink: 0 }}>
                                        <path d="M2 14L5 11L9 15L6 18L2 14Z" stroke={activeTool === 'draw' ? '#0066cc' : 'currentColor'} strokeWidth="1.5" fill="none"/>
                                        <path d="M5 11L11 5L13 7L7 13L5 11Z" stroke={activeTool === 'draw' ? '#0066cc' : 'currentColor'} strokeWidth="1.5" fill="none"/>
                                        <circle cx="12" cy="4" r="1.5" fill={activeTool === 'draw' ? '#0066cc' : 'currentColor'}/>
                                    </svg>
                                    <span style={{ color: activeTool === 'draw' ? '#0066cc' : 'inherit', fontWeight: activeTool === 'draw' ? 'bold' : 'normal' }}>Draw</span>
                                    {activeTool === 'draw' && (
                                        <div
                                            style={{
                                                width: '12px',
                                                height: '12px',
                                                borderRadius: '50%',
                                                backgroundColor: drawColor,
                                                border: '1px solid #ccc',
                                                marginLeft: 'auto'
                                            }}
                                            title={`Current color: ${drawColor}`}
                                        />
                                    )}
                                </div>
                                <div
                                    onClick={() => handleToolSelect('erase')}
                                    style={{
                                        padding: '10px 16px',
                                        cursor: 'pointer',
                                        fontSize: '13px',
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: '10px',
                                        borderBottom: '1px solid #eee',
                                        backgroundColor: activeTool === 'erase' ? '#e6f2ff' : 'white',
                                        border: activeTool === 'erase' ? '1px solid #0066cc' : 'none',
                                    }}
                                    onMouseEnter={(e) => {
                                        if (activeTool !== 'erase') {
                                            e.currentTarget.style.background = '#f0f0f0';
                                        }
                                    }}
                                    onMouseLeave={(e) => {
                                        if (activeTool !== 'erase') {
                                            e.currentTarget.style.background = 'white';
                                        } else {
                                            e.currentTarget.style.background = '#e6f2ff';
                                        }
                                    }}
                                >
                                    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" style={{ flexShrink: 0 }}>
                                        <path d="M2 10L6 6L10 10L6 14L2 10Z" stroke={activeTool === 'erase' ? '#0066cc' : 'currentColor'} strokeWidth="1.5" fill="none"/>
                                        <path d="M6 6L10 2L14 6L10 10L6 6Z" stroke={activeTool === 'erase' ? '#0066cc' : 'currentColor'} strokeWidth="1.5" fill="none"/>
                                        <line x1="8" y1="12" x2="14" y2="12" stroke={activeTool === 'erase' ? '#0066cc' : 'currentColor'} strokeWidth="1.5"/>
                                    </svg>
                                    <span style={{ color: activeTool === 'erase' ? '#0066cc' : 'inherit', fontWeight: activeTool === 'erase' ? 'bold' : 'normal' }}>Erase</span>
                                </div>
                                <div
                                    onClick={() => handleToolSelect('text')}
                                    style={{
                                        padding: '10px 16px',
                                        cursor: 'pointer',
                                        fontSize: '13px',
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: '10px',
                                        borderBottom: '1px solid #eee',
                                        backgroundColor: activeTool === 'text' ? '#e6f2ff' : 'white',
                                        border: activeTool === 'text' ? '1px solid #0066cc' : 'none',
                                    }}
                                    onMouseEnter={(e) => {
                                        if (activeTool !== 'text') {
                                            e.currentTarget.style.background = '#f0f0f0';
                                        }
                                    }}
                                    onMouseLeave={(e) => {
                                        if (activeTool !== 'text') {
                                            e.currentTarget.style.background = 'white';
                                        } else {
                                            e.currentTarget.style.background = '#e6f2ff';
                                        }
                                    }}
                                >
                                    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" style={{ flexShrink: 0 }}>
                                        {/* Small box */}
                                        <rect x="2" y="4" width="12" height="8" stroke={activeTool === 'text' ? '#0066cc' : 'currentColor'} strokeWidth="1.5" fill="none" rx="1"/>
                                        {/* T inside the box */}
                                        <line x1="5" y1="6.5" x2="11" y2="6.5" stroke={activeTool === 'text' ? '#0066cc' : 'currentColor'} strokeWidth="1.5"/>
                                        <line x1="8" y1="6.5" x2="8" y2="10.5" stroke={activeTool === 'text' ? '#0066cc' : 'currentColor'} strokeWidth="1.5"/>
                                    </svg>
                                    <span style={{ color: activeTool === 'text' ? '#0066cc' : 'inherit', fontWeight: activeTool === 'text' ? 'bold' : 'normal' }}>Add text</span>
                                </div>
                                <div
                                    onClick={() => {
                                        if (isReading) {
                                            // If currently reading, stop it directly
                                            window.speechSynthesis.cancel();
                                            // Add a small delay to ensure speech synthesis is fully stopped
                                            setTimeout(() => {
                                                setIsReading(false);
                                                speechSynthesisRef.current = null;
                                            }, 100);
                                            setShowToolsMenu(false);
                                        } else {
                                            // If not reading, start it directly without setting activeTool
                                            setShowToolsMenu(false);
                                            if (containerRef.current) {
                                                containerRef.current.style.userSelect = 'auto';
                                                containerRef.current.style.cursor = 'default';
                                            }
                                            handleReadAloud();
                                        }
                                    }}
                                    style={{
                                        padding: '10px 16px',
                                        cursor: 'pointer',
                                        fontSize: '13px',
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: '10px',
                                        backgroundColor: isReading ? '#e6f2ff' : 'white',
                                        border: isReading ? '1px solid #0066cc' : 'none',
                                    }}
                                    onMouseEnter={(e) => {
                                        if (!isReading) {
                                            e.currentTarget.style.background = '#f0f0f0';
                                        }
                                    }}
                                    onMouseLeave={(e) => {
                                        if (!isReading) {
                                            e.currentTarget.style.background = 'white';
                                        } else {
                                            e.currentTarget.style.background = '#e6f2ff';
                                        }
                                    }}
                                >
                                    {isReading ? (
                                        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" style={{ flexShrink: 0 }}>
                                            <rect x="4" y="3" width="2" height="10" fill="#0066cc"/>
                                            <rect x="10" y="3" width="2" height="10" fill="#0066cc"/>
                                        </svg>
                                    ) : (
                                        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" style={{ flexShrink: 0 }}>
                                            {/* Letter A */}
                                            <path d="M8 3L5 11H6.5L7.2 9H8.8L9.5 11H11L8 3Z" fill="currentColor"/>
                                            <path d="M7.5 7.5H8.5L8 6L7.5 7.5Z" fill="white"/>
                                            {/* Sound lines on top */}
                                            <path d="M10 2C10 2 11 2.5 11 4C11 5.5 10 6 10 6" stroke="currentColor" strokeWidth="1" fill="none"/>
                                            <path d="M11.5 1C11.5 1 13 2 13 4C13 6 11.5 7 11.5 7" stroke="currentColor" strokeWidth="1" fill="none"/>
                                            <path d="M13 0.5C13 0.5 14.5 1.5 14.5 4C14.5 6.5 13 7.5 13 7.5" stroke="currentColor" strokeWidth="1" fill="none"/>
                                        </svg>
                                    )}
                                    <span style={{ color: isReading ? '#0066cc' : 'inherit', fontWeight: isReading ? 'bold' : 'normal' }}>
                                        {isReading ? 'Stop recording' : 'Read aloud'}
                                    </span>
                                </div>
                            </div>
                        )}

                        {/* Color Picker for Highlight and Draw */}
                        {showColorPicker && (activeTool === 'highlight' || activeTool === 'draw') && (
                            <div
                                ref={colorPickerRef}
                                style={{
                                    position: 'absolute',
                                    top: '100%',
                                    left: activeTool === 'draw' ? '50px' : '0',
                                    marginTop: '4px',
                                    background: 'white',
                                    border: '1px solid rgba(0,0,0,0.15)',
                                    borderRadius: '8px',
                                    boxShadow: '0 4px 12px rgba(0,0,0,0.15)',
                                    zIndex: 1000,
                                    padding: '16px',
                                    minWidth: activeTool === 'draw' ? '320px' : '280px',
                                }}
                            >
                                <div style={{ marginBottom: '12px', fontWeight: 'bold', fontSize: '14px' }}>Colors</div>
                                
                                {activeTool === 'highlight' && (
                                    <>
                                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: '8px', marginBottom: '16px' }}>
                                            {[
                                                { color: 'rgba(255, 255, 0, 0.4)', border: '#FFD700', name: 'Yellow' },
                                                { color: 'rgba(0, 255, 0, 0.4)', border: '#00FF00', name: 'Green' },
                                                { color: 'rgba(135, 206, 235, 0.4)', border: '#87CEEB', name: 'Blue' },
                                                { color: 'rgba(255, 192, 203, 0.4)', border: '#FFC0CB', name: 'Pink' },
                                                { color: 'rgba(255, 99, 71, 0.4)', border: '#FF6347', name: 'Orange' },
                                            ].map((item, idx) => (
                                                <div
                                                    key={idx}
                                                    onClick={() => {
                                                        setHighlightColor(item.color);
                                                        setShowColorPicker(false);
                                                        setShowToolsMenu(false);
                                                    }}
                                                    style={{
                                                        width: '40px',
                                                        height: '40px',
                                                        borderRadius: '50%',
                                                        backgroundColor: item.color,
                                                        border: highlightColor === item.color ? `3px solid ${item.border}` : '2px solid #ddd',
                                                        cursor: 'pointer',
                                                        transition: 'all 0.2s',
                                                    }}
                                                    title={item.name}
                                                />
                                            ))}
                                        </div>

                                        {/* Highlight Preview */}
                                        <div style={{ 
                                            width: '280px', 
                                            height: '60px', 
                                            marginBottom: '16px',
                                            backgroundColor: '#f5f5f5',
                                            borderRadius: '4px',
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            position: 'relative'
                                        }}>
                                            <div style={{
                                                width: '200px',
                                                height: `${20 + highlightThickness * 2}px`,
                                                backgroundColor: highlightColor,
                                                borderRadius: '2px'
                                            }}>
                                            </div>
                                        </div>

                                        {/* Thickness Control */}
                                        <div style={{ marginBottom: '8px' }}>
                                            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '8px' }}>
                                                <span style={{ fontSize: '14px', fontWeight: 'bold' }}>Highlight Thickness</span>
                                                <span style={{ fontSize: '12px', color: '#666' }}>{highlightThickness}px</span>
                                            </div>
                                            <input
                                                type="range"
                                                min="1"
                                                max="8"
                                                value={highlightThickness}
                                                onChange={(e) => setHighlightThickness(parseInt(e.target.value))}
                                                style={{
                                                    width: '100%',
                                                    height: '6px',
                                                    borderRadius: '3px',
                                                    outline: 'none',
                                                    cursor: 'pointer',
                                                }}
                                            />
                                            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', color: '#666', marginTop: '4px' }}>
                                                <span>Thin</span>
                                                <span>Thick</span>
                                            </div>
                                        </div>
                                    </>
                                )}

                                {activeTool === 'draw' && (
                                    <>
                                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: '8px', marginBottom: '16px' }}>
                                            {[
                                                '#000000', '#4D4D4D', '#808080', '#A9A9A9', '#D3D3D3', '#FFFFFF',
                                                '#8B008B', '#FF0000', '#FF8C00', '#FFA500', '#FFFF00', '#FFFF99',
                                                '#00FF00', '#008000', '#008080', '#00BFFF', '#0066cc', '#000080',
                                                '#4B0082', '#8B008B', '#F5DEB3', '#D2691E', '#8B4513', '#654321',
                                                '#FF69B4', '#FFB347', '#FFFF66', '#90EE90', '#87CEEB', '#DDA0DD',
                                            ].map((color, idx) => (
                                                <div
                                                    key={idx}
                                                    onClick={() => {
                                                    setDrawColor(color);
                                                    setShowColorPicker(false);
                                                    setShowToolsMenu(false);
                                                }}
                                                    style={{
                                                        width: '36px',
                                                        height: '36px',
                                                        borderRadius: '50%',
                                                        backgroundColor: color,
                                                        border: drawColor === color ? '3px solid #0066cc' : '2px solid #ddd',
                                                        cursor: 'pointer',
                                                        transition: 'all 0.2s',
                                                    }}
                                                />
                                            ))}
                                        </div>

                                        <svg width="280" height="60" style={{ marginBottom: '16px' }}>
                                            <path
                                                d="M 20 40 Q 70 20, 120 40 T 260 40"
                                                stroke={drawColor}
                                                strokeWidth={drawThickness}
                                                fill="none"
                                                strokeLinecap="round"
                                            />
                                        </svg>

                                        <div style={{ marginBottom: '8px' }}>
                                            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '8px' }}>
                                                <span style={{ fontSize: '14px', fontWeight: 'bold' }}>Thickness</span>
                                            </div>
                                            <input
                                                type="range"
                                                min="1"
                                                max="10"
                                                value={drawThickness}
                                                onChange={(e) => setDrawThickness(parseInt(e.target.value))}
                                                style={{
                                                    width: '100%',
                                                    height: '6px',
                                                    borderRadius: '3px',
                                                    outline: 'none',
                                                    cursor: 'pointer',
                                                }}
                                            />
                                            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', color: '#666', marginTop: '4px' }}>
                                                <span>Thin</span>
                                                <span>Thick</span>
                                            </div>
                                        </div>
                                    </>
                                )}
                            </div>
                        )}
                    </div>
                </div>
                )}

                {/* Center section - Zoom and Page Controls - Hidden in fullscreen */}
                {!isFullscreen && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    {/* Zoom Out */}
                    <button
                        type="button"
                        onClick={() => setScale(s => clamp(Number((s - 0.1).toFixed(2)), 0.6, 3.0))}
                        style={{
                            appearance: 'none',
                            border: 'none',
                            background: 'transparent',
                            color: '#000',
                            cursor: 'pointer',
                            fontSize: '16px',
                            padding: '4px 8px',
                            lineHeight: 1
                        }}
                        title="Zoom out"
                    >
                        −
                    </button>
                    
                    {/* Zoom In */}
                    <button
                        type="button"
                        onClick={() => setScale(s => clamp(Number((s + 0.1).toFixed(2)), 0.6, 3.0))}
                        style={{
                            appearance: 'none',
                            border: 'none',
                            background: 'transparent',
                            color: '#000',
                            cursor: 'pointer',
                            fontSize: '16px',
                            padding: '4px 8px',
                            lineHeight: 1
                        }}
                        title="Zoom in"
                    >
                        +
                    </button>
                    
                    {/* Separator line between zoom and page controls */}
                    <div style={{ width: 1, height: 18, background: 'rgba(0,0,0,0.15)', margin: '0 8px' }} />
                    
                    {/* Page Input */}
                    <input
                        type="number"
                        min="1"
                        max={pdfDoc?.numPages || 1}
                        value={currentPage}
                        onChange={(e) => {
                            const pageNum = parseInt(e.target.value, 10);
                            if (pageNum >= 1 && pageNum <= (pdfDoc?.numPages || 1)) {
                                scrollToPage(pageNum);
                            }
                        }}
                        style={{
                            width: '40px',
                            height: '28px',
                            border: '1px solid rgba(0,0,0,0.15)',
                            borderRadius: '4px',
                            textAlign: 'center',
                            fontSize: '12px',
                            padding: '0 4px',
                            outline: 'none',
                            backgroundColor: 'white'
                        }}
                        title="Current page"
                    />
                    
                    {/* "of X" text */}
                    <span style={{ fontSize: '12px', opacity: 0.7 }}>of {pdfDoc?.numPages || 0}</span>
                    </div>
                )}

                {/* Right section - Other controls - Hidden in fullscreen except exit fullscreen */}
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    {!isFullscreen && (
                        <>
                            <div style={{ width: 1, height: 18, background: 'rgba(0,0,0,0.15)', margin: '0 2px' }} />

                            <button
                                type="button"
                                onClick={handleUndo}
                                style={{
                                    ...toolbarButtonStyle,
                                    opacity: historyIndex > 0 || highlights.length > 0 || drawings.length > 0 || textAnnotations.length > 0 || document.querySelectorAll('.highlight-overlay, .highlight-search').length > 0 ? 1 : 0.5,
                                    cursor: historyIndex > 0 || highlights.length > 0 || drawings.length > 0 || textAnnotations.length > 0 || document.querySelectorAll('.highlight-overlay, .highlight-search').length > 0 ? 'pointer' : 'not-allowed'
                                }}
                                title="Undo"
                                disabled={historyIndex <= 0 && highlights.length === 0 && drawings.length === 0 && textAnnotations.length === 0 && document.querySelectorAll('.highlight-overlay, .highlight-search').length === 0}
                            >
                                ↶
                            </button>

                            <div style={{ width: 1, height: 18, background: 'rgba(0,0,0,0.15)', margin: '0 2px' }} />

                            <button
                                type="button"
                                onClick={() => setRotation(r => (r + 270) % 360)}
                                style={toolbarButtonStyle}
                                title="Rotate left"
                            >
                                ↺
                            </button>
                            <button
                                type="button"
                                onClick={() => setRotation(r => (r + 90) % 360)}
                                style={toolbarButtonStyle}
                                title="Rotate right"
                            >
                                ↻
                            </button>

                            <div style={{ width: 1, height: 18, background: 'rgba(0,0,0,0.15)', margin: '0 2px' }} />

                            <button type="button" onClick={handleDownload} style={toolbarButtonStyle} title="Download">
                                ⤓
                            </button>
                        </>
                    )}
                    <button
                        type="button"
                        onClick={handleToggleFullscreen}
                        style={toolbarButtonStyle}
                        title={isFullscreen ? 'Exit full screen' : 'Full screen'}
                    >
                        ⛶
                    </button>
                </div>
            </div>

            <div style={{ display: 'flex', flex: 1, overflow: 'hidden' }}>
                {/* Contents Sidebar */}
                {showContents && (
                    <div
                        style={{
                            width: '280px',
                            background: 'white',
                            borderRight: '1px solid rgba(0,0,0,0.1)',
                            overflowY: 'auto',
                            flexShrink: 0,
                            display: 'flex',
                            flexDirection: 'column',
                        }}
                    >
                        <div
                            style={{
                                padding: '12px 16px',
                                borderBottom: '1px solid rgba(0,0,0,0.1)',
                                fontWeight: 'bold',
                                fontSize: '14px',
                                background: '#f9fafb',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                flexShrink: 0,
                            }}
                        >
                            <span>{outline.length > 0 ? 'Table of Contents' : 'Table of Contents'}</span>
                            <button
                                type="button"
                                onClick={() => setShowContents(false)}
                                style={{
                                    appearance: 'none',
                                    border: 'none',
                                    background: 'transparent',
                                    cursor: 'pointer',
                                    fontSize: '20px',
                                    color: '#666',
                                    padding: '0',
                                    width: '24px',
                                    height: '24px',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    borderRadius: '4px',
                                    transition: 'background 0.2s',
                                }}
                                onMouseEnter={(e) => {
                                    e.currentTarget.style.background = 'rgba(0,0,0,0.1)';
                                    e.currentTarget.style.color = '#000';
                                }}
                                onMouseLeave={(e) => {
                                    e.currentTarget.style.background = 'transparent';
                                    e.currentTarget.style.color = '#666';
                                }}
                                title="Close"
                            >
                                ×
                            </button>
                        </div>
                        <div style={{ flex: 1, overflowY: 'auto' }}>
                            {outline.length > 0 ? renderOutlineItems(outline) : renderPageList()}
                        </div>
                    </div>
                )}

                {/* PDF Pages */}
                <div
                    ref={scrollRef}
                    style={{
                        flex: 1,
                        overflowY: 'auto',
                        padding: '0',
                        textAlign: 'center',
                    }}
                >
                    {renderPages()}
                </div>
            </div>
        </div>
    );
});

const Canvas = ({ pageNum, pageElements }) => {
    const canvasRef = useRef(null);
    const textLayerRef = useRef(null);
    const renderTaskRef = useRef(null);

    useEffect(() => {
        const render = async () => {
            if (!pageElements[pageNum]) return;
            const { page, viewport } = pageElements[pageNum];
            const canvas = canvasRef.current;
            const textLayerDiv = textLayerRef.current;
            if (!canvas || !textLayerDiv) return;

            // Stop any ongoing render
            if (renderTaskRef.current) {
                renderTaskRef.current.cancel();
            }

            const dpr = window.devicePixelRatio || 1;
            const renderViewport = page.getViewport({
                scale: viewport.scale * dpr,
                rotation: viewport.rotation,
            });

            const context = canvas.getContext('2d');
            canvas.height = renderViewport.height;
            canvas.width = renderViewport.width;
            canvas.style.width = `${viewport.width}px`;
            canvas.style.height = `${viewport.height}px`;
            context.setTransform(1, 0, 0, 1, 0, 0);

            const renderContext = {
                canvasContext: context,
                viewport: renderViewport
            };

            renderTaskRef.current = page.render(renderContext);
            try {
                await renderTaskRef.current.promise;
                renderTaskRef.current = null;

                // Render text layer for selection
                textLayerDiv.innerHTML = '';
                const textContent = await page.getTextContent();
                
                textLayerDiv.style.width = `${viewport.width}px`;
                textLayerDiv.style.height = `${viewport.height}px`;

                textContent.items.forEach((item) => {
                    const tx = item.transform;
                    const fontHeight = Math.sqrt(tx[2] * tx[2] + tx[3] * tx[3]);
                    const fontSize = fontHeight * viewport.scale;

                    const span = document.createElement('span');
                    span.textContent = item.str;
                    span.style.position = 'absolute';
                    span.style.left = `${tx[4] * viewport.scale}px`;
                    span.style.top = `${(viewport.height - tx[5] * viewport.scale - fontSize)}px`;
                    span.style.fontSize = `${fontSize}px`;
                    span.style.fontFamily = item.fontName || 'sans-serif';
                    span.style.transform = `scaleX(${item.width / (item.str.length * fontSize * 0.5)})`;
                    span.style.transformOrigin = 'left bottom';
                    span.style.whiteSpace = 'pre';
                    span.style.pointerEvents = 'auto';
                    span.style.color = 'transparent';
                    span.style.userSelect = 'text';

                    textLayerDiv.appendChild(span);
                });
            } catch (err) {
                if (err.name !== 'RenderingCancelledException') {
                    // Render error occurred
                }
            }
        };
        render();

        return () => {
            if (renderTaskRef.current) {
                renderTaskRef.current.cancel();
            }
        };
    }, [pageNum, pageElements]);

    return (
        <>
            <canvas ref={canvasRef} id={`page-canvas-${pageNum}`} style={{ display: 'block', transform: 'none' }} />
            <div 
                ref={textLayerRef} 
                className="text-layer"
                style={{
                    position: 'absolute',
                    left: 0,
                    top: 0,
                    right: 0,
                    bottom: 0,
                    overflow: 'hidden',
                    lineHeight: 1,
                    pointerEvents: 'auto',
                    userSelect: 'text',
                }}
            />
        </>
    );
};

const PageThumbnail = ({ pageNum, pageElements }) => {
    const canvasRef = useRef(null);
    const [rendered, setRendered] = useState(false);

    useEffect(() => {
        const renderThumbnail = async () => {
            if (!pageElements[pageNum]) return;
            const { page } = pageElements[pageNum];
            const canvas = canvasRef.current;
            if (!canvas) return;

            // Thumbnail scale - smaller for sidebar
            const thumbnailScale = 0.3;
            const viewport = page.getViewport({ scale: thumbnailScale, rotation: 0 });

            const context = canvas.getContext('2d');
            canvas.height = viewport.height;
            canvas.width = viewport.width;
            canvas.style.width = '100%';
            canvas.style.height = 'auto';

            const renderContext = {
                canvasContext: context,
                viewport: viewport
            };

            try {
                await page.render(renderContext).promise;
                setRendered(true);
            } catch (err) {
                if (err.name !== 'RenderingCancelledException') {
                    // Thumbnail render error
                }
            }
        };
        renderThumbnail();
    }, [pageNum, pageElements]);

    return (
        <div style={{ 
            width: '100%', 
            backgroundColor: '#f5f5f5',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            minHeight: '150px',
            borderRadius: '2px',
        }}>
            {!rendered && (
                <div style={{ color: '#999', fontSize: '11px' }}>Loading...</div>
            )}
            <canvas 
                ref={canvasRef} 
                style={{ 
                    display: rendered ? 'block' : 'none',
                    width: '100%',
                    height: 'auto',
                }} 
            />
        </div>
    );
};

const toolbarButtonStyle = {
    appearance: 'none',
    border: '1px solid rgba(0,0,0,0.15)',
    background: 'rgba(0,0,0,0.05)',
    color: '#000',
    borderRadius: 6,
    padding: '6px 8px',
    cursor: 'pointer',
    lineHeight: 1,
    fontSize: 12,
};

export default SearchablePDFViewer;
