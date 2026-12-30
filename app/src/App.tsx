import { lazy } from "react";
import { BrowserRouter, Navigate, Outlet, Route, Routes } from "react-router-dom";
import { Layout } from "./components/Layout";
import { RequireAuth } from "./components/RequireAuth";
import { Inicio } from "./pages/Inicio";
import { RegistroComida } from "./pages/RegistroComida";
import { SolicitudVacacionesList, SolicitudVacacionesNuevo } from "./pages/SolicitudVacaciones";
import { CancelacionVacacionesList, CancelacionVacacionesNuevo } from "./pages/CancelacionVacaciones";
import { SolicitudPermisosList } from "./pages/SolicitudPermisos";
import { SolicitudPermisosNuevo } from "./pages/SolicitudPermisosNuevo";
import { HorasExtraList, HorasExtraNuevo } from "./pages/HorasExtra";
import { ReposicionList, ReposicionNuevo } from "./pages/Reposicion";
import { HomeOfficeList, HomeOfficeNuevo } from "./pages/HomeOffice";
import { ViajeList, ViajeNuevo } from "./pages/Viaje";
import { CalendarioEquipo } from "./pages/CalendarioEquipo";
import { Perfil } from "./pages/Perfil";
import { LoginPage } from "./pages/LoginPage";

const AdminPermisos = lazy(() => import("./pages/AdminPermisos").then((m) => ({ default: m.AdminPermisos })));
const AdminDepartamentos = lazy(() => import("./pages/AdminDepartamentos").then((m) => ({ default: m.AdminDepartamentos })));
const AdminEmpleados = lazy(() => import("./pages/AdminEmpleados").then((m) => ({ default: m.AdminEmpleados })));
const AdminReportes = lazy(() => import("./pages/AdminReportes").then((m) => ({ default: m.AdminReportes })));

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="login" element={<LoginPage />} />
        <Route element={<RequireAuth><Outlet /></RequireAuth>}>
          <Route element={<Layout />}>
            <Route index element={<Inicio />} />
            <Route path="operacion/comida" element={<RegistroComida />} />
            <Route path="operacion/vacaciones" element={<SolicitudVacacionesList />} />
            <Route path="operacion/vacaciones/nuevo" element={<SolicitudVacacionesNuevo />} />
            <Route path="operacion/vacaciones/cancelacion" element={<CancelacionVacacionesList />} />
            <Route path="operacion/vacaciones/cancelacion/nuevo" element={<CancelacionVacacionesNuevo />} />
            <Route path="operacion/calendario" element={<CalendarioEquipo />} />
            <Route path="operacion/permisos" element={<SolicitudPermisosList />} />
            <Route path="operacion/permisos/nuevo" element={<SolicitudPermisosNuevo />} />
            <Route path="operacion/horas-extra" element={<HorasExtraList />} />
            <Route path="operacion/horas-extra/nuevo" element={<HorasExtraNuevo />} />
            <Route path="operacion/reposicion" element={<ReposicionList />} />
            <Route path="operacion/reposicion/nuevo" element={<ReposicionNuevo />} />
            <Route path="operacion/home-office" element={<HomeOfficeList />} />
            <Route path="operacion/home-office/nuevo" element={<HomeOfficeNuevo />} />
            <Route path="operacion/viaje" element={<ViajeList />} />
            <Route path="operacion/viaje/nuevo" element={<ViajeNuevo />} />
            <Route path="perfil" element={<Perfil />} />
            <Route path="admin" element={<Navigate to="/admin/permisos" replace />} />
            <Route path="admin/permisos" element={<AdminPermisos />} />
            <Route path="admin/departamentos" element={<AdminDepartamentos />} />
            <Route path="admin/empleados" element={<AdminEmpleados />} />
            <Route path="admin/reportes" element={<AdminReportes />} />
          </Route>
        </Route>
      </Routes>
    </BrowserRouter>
  );
}
