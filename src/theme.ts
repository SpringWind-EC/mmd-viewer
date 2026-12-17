import { createTheme } from "@mui/material/styles";

export const theme = createTheme({
  palette: {
    mode: "dark",
    background: { default: "#101015", paper: "#1b1b23" },
    primary: { main: "#b6a1ff", contrastText: "#1b103c" },
    text: { primary: "#f6f5fc", secondary: "#aaa9ba" },
    divider: "#32323f",
    success: { main: "#7ee1c1" },
    error: { main: "#ff929e" },
  },
  typography: {
    fontFamily: '"Inter Variable", system-ui, sans-serif',
    fontSize: 14,
    button: { textTransform: "none", fontWeight: 610, letterSpacing: "-.01em" },
  },
  shape: { borderRadius: 10 },
  components: {
    MuiButton: {
      defaultProps: { disableElevation: true },
      styleOverrides: {
        root: { minHeight: 38, paddingInline: 16, fontSize: 13 },
        outlined: { borderColor: "#40404e", color: "#eeedf8", "&:hover": { background: "#33323f" } },
      },
    },
    MuiIconButton: { styleOverrides: { root: { borderRadius: 8, color: "#bebdce", "&:hover": { color: "#fff" } } } },
    MuiPaper: { styleOverrides: { root: { backgroundImage: "none" } } },
    MuiTextField: { defaultProps: { fullWidth: true, size: "small" } },
    MuiOutlinedInput: { styleOverrides: { root: { background: "#13131a", fontSize: 14 } } },
    MuiTooltip: { styleOverrides: { tooltip: { background: "#414050", fontSize: 12 } } },
    MuiDialog: { styleOverrides: { paper: { border: "1px solid #383847", borderRadius: 18 } } },
    MuiCssBaseline: { styleOverrides: (t) => ({
      ":root": {
        "--accent": t.palette.primary.main, "--muted": t.palette.text.secondary,
        "--line": t.palette.divider, "--panel": t.palette.background.paper,
      },
    }) },
  },
});
