import React, { useState, useEffect } from 'react';
import {
    Box, Typography, Tabs, Tab, TabList, TabPanel,
    List, ListItem, ListItemButton,
    Input, Button, IconButton, Sheet, Alert
} from '@mui/joy';
import SearchIcon from '@mui/icons-material/Search';
import ClearIcon from '@mui/icons-material/Clear';
import MouseIcon from '@mui/icons-material/Mouse';
import { getDocumentChunks } from '../services/api';

export default function SearchableSidebar({ fileId, onChunkClick, viewerRef, onTabChange }) {
    const [index, setIndex] = useState(0);
    const [chunks, setChunks] = useState([]);
    // const [loading, setLoading] = useState(false); // Removed unused variable
    const [searchQuery, setSearchQuery] = useState('');
    const [searchResults, setSearchResults] = useState([]);
    const [searchStats, setSearchStats] = useState('');
    const [activeChunkId, setActiveChunkId] = useState(null);
    const [activeSearchId, setActiveSearchId] = useState(null);
    const [selectionText, setSelectionText] = useState('');

    useEffect(() => {
        if (fileId) {
            // setLoading(true); // Removed unused loading state
            getDocumentChunks(fileId).then(data => {
                setChunks(data);
                // setLoading(false); // Removed unused loading state
            }).catch(err => {
                console.error("Failed to fetch chunks", err);
                // setLoading(false); // Removed unused loading state
            });
        }
    }, [fileId]);

    // Update selection text from viewer if tab is 'Select'
    useEffect(() => {
        const interval = setInterval(() => {
            if (index === 2 && viewerRef.current) {
                const text = viewerRef.current.getSelectionText();
                if (text !== selectionText) setSelectionText(text);
            }
        }, 500);
        return () => clearInterval(interval);
    }, [index, selectionText, viewerRef]);

    const handleTabChange = (event, newValue) => {
        console.log('Tab changed to:', newValue);
        setIndex(newValue);
        
        // Clear previous states when switching tabs
        if (newValue !== 1) {
            setSearchQuery('');
            setSearchResults([]);
            setSearchStats('');
        }
        if (newValue !== 2) {
            setSelectionText('');
        }
        
        // Set selection mode for interactive mode
        if (viewerRef?.current) {
            viewerRef.current.setSelectionMode(newValue === 2);
            viewerRef.current.clearHighlights();
            if (newValue !== 2) viewerRef.current.clearSelection();
        }
        if (onTabChange) onTabChange(newValue);
    };

    const handleSearch = async () => {
        const query = searchQuery.trim().toLowerCase();
        if (!query) {
            setSearchStats('Please enter a search term.');
            return;
        }
        
        setSearchResults([]);
        setSearchStats('Searching...');
        
        if (viewerRef.current) {
            viewerRef.current.clearHighlights();
        }

        await handleInteractiveSearch(query);
    };

    const handleInteractiveSearch = async (query) => {
        const pdfDoc = viewerRef.current.getPDFDoc();
        const pageElements = viewerRef.current.getPageElements();

        let totalMatches = 0;
        let results = [];

        for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum++) {
            const pageObj = pageElements[pageNum];
            if (!pageObj) continue;

            try {
                const textContent = await pageObj.page.getTextContent();
                const items = textContent.items;

                let fullText = "";
                const itemMap = [];

                items.forEach(item => {
                    if (!item.str) return; // Skip empty items
                    const str = item.str;
                    const start = fullText.length;
                    fullText += str;
                    const end = fullText.length;
                    itemMap.push({ start, end, item });
                    // Add space if the item doesn't end with whitespace
                    if (str && !str.match(/\s$/)) fullText += " ";
                });

                if (!fullText.trim()) continue; // Skip empty pages

                // Create a more flexible search pattern
                const parts = query.split(/\s+/).filter(part => part.length > 0);
                const escapedParts = parts.map(p => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
                const patternStr = escapedParts.join('\\s+');
                const regex = new RegExp(patternStr, 'gi');

                let match;
                while ((match = regex.exec(fullText)) !== null) {
                    totalMatches++;
                    const matchStart = match.index;
                    const matchEnd = matchStart + match[0].length;
                    const matchedItems = itemMap.filter(m => (m.start < matchEnd && m.end > matchStart));

                    if (matchedItems.length > 0) {
                        // Create better context with word boundaries
                        const contextStart = Math.max(0, matchStart - 50);
                        const contextEnd = Math.min(fullText.length, matchEnd + 50);
                        let contextStr = fullText.substring(contextStart, contextEnd);
                        
                        // Trim to word boundaries
                        if (contextStart > 0) {
                            const firstSpace = contextStr.indexOf(' ');
                            if (firstSpace > 0) contextStr = contextStr.substring(firstSpace + 1);
                        }
                        if (contextEnd < fullText.length) {
                            const lastSpace = contextStr.lastIndexOf(' ');
                            if (lastSpace > 0) contextStr = contextStr.substring(0, lastSpace);
                        }

                        results.push({
                            id: `search-res-${totalMatches}`,
                            pageNum,
                            context: contextStr,
                            items: matchedItems.map(m => m.item),
                            matchText: match[0]
                        });
                    }
                    
                    // Prevent infinite loop
                    if (match.index === regex.lastIndex) {
                        regex.lastIndex++;
                    }
                }
            } catch (error) {
                console.error(`Error processing page ${pageNum}:`, error);
                continue;
            }
        }

        setSearchResults(results);
        setSearchStats(totalMatches > 0 ? `Found ${totalMatches} matches.` : 'No matches found.');
    };

    const handleClearSearch = () => {
        setSearchQuery('');
        setSearchResults([]);
        setSearchStats('');
        setActiveSearchId(null);
        if (viewerRef.current) {
            viewerRef.current.clearHighlights();
        }
    };

    return (
        <Sheet sx={{
            height: '100%',
            display: 'flex',
            flexDirection: 'column',
            borderRight: '1px solid',
            borderColor: 'divider',
            bgcolor: 'background.surface',
        }}>
            <Tabs
                aria-label="Searchable tabs"
                value={index}
                onChange={handleTabChange}
                sx={{
                    bgcolor: 'transparent',
                    flex: 1,
                    display: 'flex',
                    flexDirection: 'column',
                    minHeight: 0
                }}
            >
                <TabList tabFlex={1} size="sm">
                    <Tab variant="plain" color="neutral">Sections</Tab>
                    <Tab variant="plain" color="neutral">Search</Tab>
                    <Tab variant="plain" color="neutral">Select</Tab>
                </TabList>

                <Box sx={{
                }}>
                    <TabPanel value={0} sx={{ p: 0, flex: 1, display: 'flex', flexDirection: 'column', overflowY: 'auto' }}>
                        <Box sx={{ p: 2, borderBottom: '1px solid', borderColor: 'divider' }}>
                            <Typography level="body-xs" textColor="neutral.500">
                                {chunks.length} total sections processed
                            </Typography>
                        </Box>
                        <List size="sm" sx={{
                            '--ListItem-paddingLeft': '10px', flex: 1,
                            overflowY: 'auto',
                            minHeight: 0,
                            display: 'flex',
                            flexDirection: 'column'
                        }}>
                            {chunks.map((chunk, i) => {
                                // Handle both field name formats
                                const markdownContent = chunk.MarkdownContent || chunk["Markdown Content"] || "";
                                const pageNumber = chunk["Page Number"] || chunk.PageNumber || 0;
                                const lineID = chunk.LineID || [];
                                const fullPath = chunk.FullPath || "";
                                
                                return (
                                <ListItem key={i}>
                                    <ListItemButton
                                        selected={activeChunkId === chunk.ChunkID}
                                        onClick={() => {
                                            setActiveChunkId(chunk.ChunkID);
                                            onChunkClick(chunk);
                                        }}
                                        sx={{
                                            flexDirection: 'column',
                                            alignItems: 'flex-start',
                                            borderBottom: '1px solid',
                                            borderColor: 'divider'
                                        }}
                                    >
                                        <Box sx={{ width: '100%' }}>
                                            {/* Headers */}
                                            {(() => {
                                                const parseHeaders = (fullPath) => {
                                                    if (!fullPath) return [{ level: 1, text: 'Section' }];
                                                    return fullPath
                                                        .split("->")
                                                        .map(h => {
                                                            const match = h.match(/^#+/);
                                                            const level = match ? match[0].length : 1;
                                                            const text = h.replace(/^#+/, "").trim();
                                                            return { level, text };
                                                        });
                                                };

                                                const headerStyleMap = {
                                                    1: { level: "title-md", fontWeight: 700 },
                                                    2: { level: "title-sm", fontWeight: 600 },
                                                    3: { level: "body-sm", fontWeight: 500 },
                                                    4: { level: "body-sm", fontWeight: 500 },
                                                };

                                                return parseHeaders(fullPath).map((h, idx) => {
                                                    const style = headerStyleMap[h.level] || headerStyleMap[4];
                                                    return (
                                                        <Typography
                                                            key={idx}
                                                            level={style.level}
                                                            sx={{
                                                                fontWeight: style.fontWeight,
                                                                opacity: 1 - h.level * 0.08,
                                                                mb: 0.5,
                                                            }}
                                                        >
                                                            {h.text}
                                                        </Typography>
                                                    );
                                                });
                                            })()}

                                            <Typography level="body-xs" textColor="neutral.500">
                                                {markdownContent.slice(0, 100)}
                                            </Typography>

                                            <Box sx={{ display: 'flex', justifyContent: 'space-between', width: '100%', mt: 1 }}>
                                                <Typography level="body-xs" textColor="neutral.500">
                                                    Page {pageNumber}
                                                </Typography>
                                                <Typography level="body-xs" textColor="neutral.500">
                                                    {lineID?.length || 0} lines
                                                </Typography>
                                            </Box>
                                        </Box>
                                    </ListItemButton>
                                </ListItem>
                            )})}
                        </List>
                    </TabPanel>

                    <TabPanel value={1} sx={{ p: 0, flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
                        <Box sx={{ p: 2, borderBottom: '1px solid', borderColor: 'divider' }}>
                            <Box sx={{ display: 'flex', gap: 1 }}>
                                <Input
                                    fullWidth
                                    size="sm"
                                    placeholder="Search in PDF..."
                                    value={searchQuery}
                                    onChange={(e) => setSearchQuery(e.target.value)}
                                    onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
                                    endDecorator={
                                        <IconButton size="sm" onClick={handleClearSearch}>
                                            <ClearIcon />
                                        </IconButton>
                                    }
                                />
                                <Button 
                                    size="sm" 
                                    onClick={handleSearch}
                                    disabled={!searchQuery.trim()}
                                >
                                    <SearchIcon />
                                </Button>
                            </Box>
                            {searchStats && (
                                <Typography level="body-xs" sx={{ mt: 1 }} textColor="neutral.500">
                                    {searchStats}
                                </Typography>
                            )}
                        </Box>
                        <List size="sm" sx={{ flex: 1, overflowY: 'auto', minHeight: 0 }}>
                            {searchResults.length === 0 && searchStats && !searchStats.includes('Searching') && !searchStats.includes('No matches') && (
                                <ListItem>
                                    <Alert size="sm" variant="soft" color="neutral">
                                        {searchStats}
                                    </Alert>
                                </ListItem>
                            )}
                            {searchResults.map((res, i) => (
                                <ListItem key={i}>
                                    <ListItemButton
                                        selected={activeSearchId === res.id}
                                        onClick={() => {
                                            console.log('Clicking search result:', res);
                                            setActiveSearchId(res.id);
                                            
                                            if (viewerRef.current && res.items) {
                                                viewerRef.current.clearHighlights();
                                                res.items.forEach(item => {
                                                    console.log('Highlighting item:', item);
                                                    viewerRef.current.highlightTextItem(res.pageNum, item);
                                                });
                                            }
                                        }}
                                        sx={{ flexDirection: 'column', alignItems: 'flex-start', borderBottom: '1px solid', borderColor: 'divider' }}
                                    >
                                        <Typography level="title-xs">
                                            Match {i + 1} on Page {res.pageNum}
                                            {res.chunk && ` - ${res.chunk.FullPath?.split('->').pop()?.replace(/^#+/, '').trim() || 'Section'}`}
                                        </Typography>
                                        <Typography level="body-xs" sx={{
                                            display: '-webkit-box',
                                            WebkitLineClamp: 3,
                                            WebkitBoxOrient: 'vertical',
                                            overflow: 'hidden',
                                            wordBreak: 'break-word'
                                        }}>
                                            ...{res.context}...
                                        </Typography>
                                    </ListItemButton>
                                </ListItem>
                            ))}
                        </List>
                    </TabPanel>

                    <TabPanel value={2} sx={{ p: 2, flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
                        <Alert
                            size="sm"
                            variant="soft"
                            color="primary"
                            startDecorator={<MouseIcon />}
                            sx={{ mb: 2 }}
                        >
                            {'Draw a box on the PDF to select text.'}
                        </Alert>
                        <Typography level="title-sm" sx={{ mb: 1 }}>Selected Text:</Typography>
                        <Sheet
                            variant="outlined"
                            sx={{
                                p: 1,
                                minHeight: '150px',
                                maxHeight: '300px',
                                overflowY: 'auto',
                                borderRadius: 'sm',
                                bgcolor: 'background.level1',
                            }}
                        >
                            <Typography level="body-sm">
                                {selectionText || 'No text selected yet.'}
                            </Typography>
                        </Sheet>
                        <Button
                            fullWidth
                            variant="outlined"
                            color="danger"
                            size="sm"
                            sx={{ mt: 2 }}
                            onClick={() => {
                                setSelectionText('');
                                if (viewerRef.current) {
                                    viewerRef.current.clearSelection();
                                }
                            }}
                        >
                            Clear Selection
                        </Button>
                    </TabPanel>
                </Box>
            </Tabs>
        </Sheet >
    );
}
