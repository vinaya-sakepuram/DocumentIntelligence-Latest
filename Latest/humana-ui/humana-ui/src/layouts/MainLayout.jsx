import React from 'react';
import { Box, Sheet } from '@mui/joy';
import { useLocation } from 'react-router-dom';
import Sidebar from '../components/Sidebar';
import AppBreadcrumbs from '../components/Breadcrumbs';

export default function MainLayout({ children }) {
  const [isSidebarCollapsed, setIsSidebarCollapsed] = React.useState(false);
  const location = useLocation();
  const isChartView = React.useMemo(() => {
    const params = new URLSearchParams(location.search || '');
    return params.get('view') === 'chart';
  }, [location.search]);

  return (
    <Box sx={{ display: 'flex', minHeight: '100vh' }}>
      <Sidebar
        collapsed={isSidebarCollapsed}
        onToggle={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
      />
      <Box
        component="main"
        sx={{
          flex: 1,
          display: 'flex',
          flexDirection: 'column',
          minWidth: 0,
          height: '100vh',
          overflow: 'hidden',
          bgcolor: 'background.body', // Default background
        }}
      >
        {!isChartView && (
          <Sheet
            sx={{
              p: 2,
              borderBottom: '1px solid',
              borderColor: 'divider',
              display: 'flex',
              alignItems: 'center',
            }}
          >
            <AppBreadcrumbs />
          </Sheet>
        )}
        <Box sx={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column' }}>
          {children}
        </Box>
      </Box>
    </Box>
  );
}
