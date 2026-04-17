import React, { useState, useRef } from 'react';
import {
  Box,
  Typography,
  Button,
  Card,
  CardContent,
  IconButton,
  LinearProgress,
  Sheet,
  AspectRatio,
  Stack,
  Snackbar,
} from '@mui/joy';
import { useNavigate } from 'react-router-dom';
import CloudUploadIcon from '@mui/icons-material/CloudUpload';
import PictureAsPdfIcon from '@mui/icons-material/PictureAsPdf';
import DeleteIcon from '@mui/icons-material/Delete';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import ErrorIcon from '@mui/icons-material/Error';
import { uploadDocuments } from '../services/api';

export default function Home() {
  const [files, setFiles] = useState([]);
  const [processing, setProcessing] = useState(false);
  const [snackbar, setSnackbar] = useState({ open: false, message: '', color: 'success' });
  const fileInputRef = useRef(null);
  const navigate = useNavigate();

  const handleFileChange = (e) => {
    if (e.target.files && e.target.files.length > 0) {
      setFiles((prev) => [...prev, ...Array.from(e.target.files)]);
    }
  };

  const handleDrop = (e) => {
    e.preventDefault();
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      setFiles((prev) => [...prev, ...Array.from(e.dataTransfer.files)]);
    }
  };

  const handleDragOver = (e) => {
    e.preventDefault();
  };

  const removeFile = (index) => {
    setFiles((prev) => prev.filter((_, i) => i !== index));
  };

  const handleProcess = async () => {
    if (files.length === 0) return;
    setProcessing(true);

    try {
      // Simulate progress for UX before/during request
      const timer = setInterval(() => {
        // Progress simulation removed since progress state is not used
      }, 500);

      await uploadDocuments(files);

      clearInterval(timer);

      // Show success notification
      setSnackbar({
        open: true,
        message: `Successfully processed ${files.length} document${files.length > 1 ? 's' : ''}`,
        color: 'success'
      });

      // Redirect after 2 seconds
      setTimeout(() => {
        navigate('/results/uploads'); // Redirecting to "latest" upload or just uploads view
      }, 2000);

    } catch (error) {
      console.error("Upload failed", error);
      setProcessing(false);
      
      const errorMessage = error.response?.data?.detail || error.message || "Processing failed. Please try again.";
      
      // Show error notification
      setSnackbar({
        open: true,
        message: `Upload failed: ${errorMessage}`,
        color: 'danger'
      });
    }
  };


  return (
    <Box sx={{ p: 4, display: 'flex', flexDirection: 'column', gap: 4, height: '100%' }}>

      {/* Upload Box */}
      <Sheet
        variant="outlined"
        sx={{
          borderRadius: 'lg',
          borderStyle: 'dashed',
          borderWidth: '2px',
          borderColor: 'neutral.400',
          p: 6,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 2,
          cursor: processing ? 'not-allowed' : 'pointer',
          transition: 'border-color 0.2s',
          '&:hover': {
            borderColor: processing ? 'neutral.400' : 'primary.500',
            bgcolor: processing ? 'transparent' : 'background.level1',
          },
        }}
        onDrop={!processing ? handleDrop : undefined}
        onDragOver={!processing ? handleDragOver : undefined}
        onClick={() => !processing && fileInputRef.current?.click()}
      >
        <CloudUploadIcon sx={{ fontSize: 64, color: 'primary.500' }} />
        <Typography level="h3" textAlign="center">
          Upload PDF Documents
        </Typography>
        <Typography level="body-md" color="neutral">
          Drag & drop files here or click to browse
        </Typography>
        <input
          type="file"
          hidden
          multiple
          accept=".pdf"
          ref={fileInputRef}
          onChange={handleFileChange}
          disabled={processing}
        />
      </Sheet>

      {/* Processing Ribbon & List */}
      {files.length > 0 && (
        <Box sx={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>

          {/* Ribbon */}
          <Sheet
            variant="soft"
            sx={{
              p: 2,
              borderRadius: 'md',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              bgcolor: 'neutral.700', // Soft neutral
              position: 'relative',
              overflow: 'hidden',
            }}
          >
            <Typography level="title-md" startDecorator={<PictureAsPdfIcon sx={{ color: 'white' }} />} sx={{ color: 'white' }}>
              {files.length} Document{files.length !== 1 ? 's' : ''} Staged
            </Typography>

            <Button
              variant="solid"
              color="primary"
              onClick={handleProcess}
              disabled={processing}
              endDecorator={processing ? null : <CheckCircleIcon />}
            >
              {processing ? 'Processing...' : 'Process Files'}
            </Button>

            {/* Progress Bar inside ribbon */}
            {processing && (
              <LinearProgress
                determinate={false}
                // value={progress}
                sx={{
                  position: 'absolute',
                  bottom: 0,
                  left: 0,
                  right: 0,
                  '--LinearProgress-radius': '0px',
                  '--LinearProgress-thickness': '3px',
                  color: 'primary.400',
                }}
              />
            )}
          </Sheet>


          {/* Horizontal Cards List */}
          <Stack direction="row" spacing={2} sx={{ overflowX: 'auto', py: 1 }}>
            {files.map((file, index) => (
              <Card
                key={index}
                variant="outlined"
                orientation="horizontal"
                sx={{
                  width: 280,
                  gap: 2,
                  alignItems: 'center',
                  '--Card-padding': '12px',
                  flexShrink: 0,
                }}
              >
                <AspectRatio ratio="1" sx={{ width: 48, borderRadius: 'sm' }}>
                  <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', bgcolor: 'primary.100' }}>
                    <PictureAsPdfIcon sx={{ color: 'primary.500' }} />
                  </Box>
                </AspectRatio>
                <CardContent>
                  <Typography level="title-sm" noWrap sx={{ maxWidth: 140 }}>
                    {file.name}
                  </Typography>
                  <Typography level="body-xs">
                    {(file.size / 1024 / 1024).toFixed(2)} MB
                  </Typography>
                </CardContent>
                <IconButton
                  size="sm"
                  variant="plain"
                  color="danger"
                  onClick={(e) => {
                    e.stopPropagation();
                    removeFile(index);
                  }}
                  disabled={processing}
                >
                  <DeleteIcon />
                </IconButton>
              </Card>
            ))}
          </Stack>

        </Box>
      )}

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
