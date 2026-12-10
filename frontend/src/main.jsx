import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App.jsx";
import { AuthProvider } from "./contexts/AuthContext.jsx";
import { SimulationProvider } from "./contexts/SimulationContext.jsx";
import "./styles/global.css";
import "./styles/fichas.css";

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <SimulationProvider>
          <App />
        </SimulationProvider>
      </AuthProvider>
    </BrowserRouter>
  </StrictMode>,
);
