import { Navigate, Route, Routes } from "react-router";
import { GuestOnly, RequireAuth } from "./auth/guards";
import { AppShell } from "./screens/AppShell";
import { LoginScreen } from "./screens/LoginScreen";
import { ComingSoon, Home } from "./screens/placeholders";
import { RegisterScreen } from "./screens/RegisterScreen";

export function App() {
  return (
    <Routes>
      <Route element={<GuestOnly />}>
        <Route path="/login" element={<LoginScreen />} />
        <Route path="/register" element={<RegisterScreen />} />
      </Route>
      {/* Everything else needs a login, unknown addresses included. */}
      <Route element={<RequireAuth />}>
        <Route element={<AppShell />}>
          <Route index element={<Home />} />
          <Route path="/clients" element={<ComingSoon section="clients" />} />
          <Route path="/agenda" element={<ComingSoon section="agenda" />} />
          <Route path="/payments" element={<ComingSoon section="payments" />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Route>
    </Routes>
  );
}
