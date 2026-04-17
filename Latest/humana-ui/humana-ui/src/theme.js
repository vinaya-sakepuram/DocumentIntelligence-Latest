import { extendTheme } from '@mui/joy/styles';

const theme = extendTheme({
    colorSchemes: {
        light: {
            palette: {
                primary: {
                    50: '#e3f2fd',
                    100: '#bbdefb',
                    200: '#90caf9',
                    300: '#64b5f6',
                    400: '#42a5f5',
                    500: '#0077C8', // Base Primary
                    600: '#1e88e5',
                    700: '#1976d2',
                    800: '#1565c0',
                    900: '#0d47a1',
                    solidBg: '#0077C8',
                    solidHoverBg: '#0d47a1',
                    softColor: '#0077C8',
                    softBg: '#99CCE8', // Secondary/Soft
                },
                neutral: {
                    // Customizing neutral to fit the "Premium" look
                },
                success: {
                    solidBg: '#C5E86C',
                },
                info: {
                    solidBg: '#71C5E8',
                }
            },
        },
    },
    fontFamily: {
        body: '"Inter", var(--joy-fontFamily-fallback)',
        display: '"Inter", var(--joy-fontFamily-fallback)',
    },
});

export default theme;
