import { Navigate, Outlet } from "react-router";
import { useToken } from "./session";

/** Everything inside needs a login. Also reacts when the session ends later. */
export function RequireAuth() {
  return useToken() ? <Outlet /> : <Navigate to="/login" replace />;
}

/** Login and register: a logged-in user goes to the application. */
export function GuestOnly() {
  return useToken() ? <Navigate to="/" replace /> : <Outlet />;
}
