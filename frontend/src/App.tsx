import { Navigate, Route, Routes } from "react-router";
import { GuestOnly, RequireAuth } from "./auth/guards";
import { AgendaScreen } from "./screens/AgendaScreen";
import { EditAppointmentScreen, NewAppointmentScreen } from "./screens/AppointmentFormScreen";
import { AppointmentScreen } from "./screens/AppointmentScreen";
import { AppShell } from "./screens/AppShell";
import { ClientFormScreen } from "./screens/ClientFormScreen";
import { ClientsScreen } from "./screens/ClientsScreen";
import { HomeScreen } from "./screens/HomeScreen";
import { LoginScreen } from "./screens/LoginScreen";
import { ComingSoon } from "./screens/placeholders";
import { RegisterScreen } from "./screens/RegisterScreen";
import { ServiceFormScreen } from "./screens/ServiceFormScreen";
import { ServicesScreen } from "./screens/ServicesScreen";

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
          <Route index element={<HomeScreen />} />
          <Route path="/clients" element={<ClientsScreen />} />
          <Route path="/clients/new" element={<ClientFormScreen />} />
          <Route path="/clients/:id" element={<ClientFormScreen />} />
          <Route path="/services" element={<ServicesScreen />} />
          <Route path="/services/new" element={<ServiceFormScreen />} />
          <Route path="/services/:id" element={<ServiceFormScreen />} />
          <Route path="/agenda" element={<AgendaScreen />} />
          <Route path="/agenda/new" element={<NewAppointmentScreen />} />
          <Route path="/agenda/:id" element={<AppointmentScreen />} />
          <Route path="/agenda/:id/edit" element={<EditAppointmentScreen />} />
          <Route path="/payments" element={<ComingSoon section="payments" />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Route>
    </Routes>
  );
}
