import React from 'react';
import { Breadcrumbs, Link, Typography } from '@mui/joy';
import { useLocation, Link as RouterLink } from 'react-router-dom';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import HomeIcon from '@mui/icons-material/Home';

export default function AppBreadcrumbs() {
  const location = useLocation();
  const pathnames = location.pathname.split('/').filter((x) => x);

  return (
    <Breadcrumbs
      separator={<ChevronRightIcon fontSize="sm" />}
      aria-label="breadcrumbs"
      sx={{ pl: 0 }}
    >
      <Link component={RouterLink} to="/" color="neutral">
        <HomeIcon sx={{ mr: 0.5 }} fontSize="inherit" />
        Home
      </Link>
      {pathnames.map((value, index) => {
        const last = index === pathnames.length - 1;
        const to = `/${pathnames.slice(0, index + 1).join('/')}`;
        const label = value.charAt(0).toUpperCase() + value.slice(1);
        
        return last ? (
          <Typography key={to} color="primary" fontWeight={500}>
            {label}
          </Typography>
        ) : (
          <Link component={RouterLink} to={to} key={to} color="neutral">
            {label}
          </Link>
        );
      })}
    </Breadcrumbs>
  );
}
