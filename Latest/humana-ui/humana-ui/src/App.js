import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { CssVarsProvider } from '@mui/joy/styles';
import CssBaseline from '@mui/joy/CssBaseline';
import theme from './theme';
import MainLayout from './layouts/MainLayout';
import Home from './pages/Home';
import DocumentList from './pages/views/DocumentList';
import PatientList from './pages/views/PatientList';
import UploadList from './pages/views/UploadList';
import DocumentDetail from './pages/DocumentDetail';
import CombinedChart from './pages/CombinedChart';

function App() {
  return (
    <CssVarsProvider theme={theme} defaultMode="light">
      <CssBaseline />
      <BrowserRouter>
        <Routes>
          {/* Root Route - Home */}
          <Route path="/" element={
            <MainLayout>
              <Home />
            </MainLayout>
          } />

          {/* Results Routes */}
          <Route path="/results" element={
            <MainLayout>
              <Navigate to="/results/documents" replace />
            </MainLayout>
          } />

          <Route path="/results/documents" element={
            <MainLayout>
              <DocumentList />
            </MainLayout>
          } />
          <Route path="/results/documents/:id" element={
            <MainLayout>
              <DocumentDetail />
            </MainLayout>
          } />

          {/* Path-based Filtering Routes */}
          <Route path="/results/patient/:patientId" element={
            <MainLayout>
              <DocumentList />
            </MainLayout>
          } />
          <Route path="/results/patient/:patientId/documents/:id" element={
            <MainLayout>
              <DocumentDetail />
            </MainLayout>
          } />

          <Route path="/results/upload/:uploadId" element={
            <MainLayout>
              <DocumentList />
            </MainLayout>
          } />
          <Route path="/results/upload/:uploadId/documents/:id" element={
            <MainLayout>
              <DocumentDetail />
            </MainLayout>
          } />

          {/* Combined Chart Routes */}
          <Route path="/results/combined/:patientId/:uploadId" element={
            <MainLayout>
              <CombinedChart />
            </MainLayout>
          } />
          <Route path="/results/upload/:uploadId/combined/:patientId" element={
            <MainLayout>
              <CombinedChart />
            </MainLayout>
          } />

          <Route path="/results/patients" element={
            <MainLayout>
              <PatientList />
            </MainLayout>
          } />

          <Route path="/results/uploads" element={
            <MainLayout>
              <UploadList />
            </MainLayout>
          } />

          {/* Fallback */}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </CssVarsProvider>
  );
}

export default App;
