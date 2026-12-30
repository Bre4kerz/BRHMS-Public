import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { Suspense, useEffect, useRef, useState } from "react";
import {
  Airplane, ArrowsClockwise, Bell, Buildings, CalendarBlank, CaretDown, CaretRight, ChartBar, ClipboardText,
  ForkKnife, House, Laptop, List, Moon, SignOut, Sun, Timer, UserCircle, UsersThree,
  X, XCircle, type Icon as PhosphorIcon,
} from "@phosphor-icons/react";
import { contarMisAprobacionesPendientes, contarVacacionesPorVencer, getCurrentEmployee, isApprover } from "../lib/data";
import { getTheme, setTheme, type Theme } from "../lib/theme";
import BoringButton from "./BoringButton";
import { useAuth } from "../contexts/AuthContext";
import { Logo } from "./Logo";

const operacionGroups: { label: string; links: { to: string; label: string; icon: PhosphorIcon }[] }[] = [
  {
    label: "Asistencia",
    links: [
      { to: "/operacion/comida", label: "Registro de comida", icon: ForkKnife },
      { to: "/operacion/horas-extra", label: "Solicitud de horas extra", icon: Timer },
      { to: "/operacion/reposicion", label: "Solicitud de reposición", icon: ArrowsClockwise },
    ],
  },
  {
    label: "Vacaciones",
    links: [
      { to: "/operacion/vacaciones", label: "Solicitud de vacaciones", icon: Airplane },
      { to: "/operacion/vacaciones/cancelacion", label: "Cancelación de vacaciones", icon: XCircle },
      { to: "/operacion/calendario", label: "Calendario de equipo", icon: CalendarBlank },
    ],
  },
  {
    label: "Permisos",
    links: [
      { to: "/operacion/permisos", label: "Solicitud de permisos", icon: ClipboardText },
      { to: "/operacion/home-office", label: "Solicitud de home office", icon: Laptop },
      { to: "/operacion/viaje", label: "Solicitud de viaje", icon: Airplane },
    ],
  },
];

const adminLinks: { to: string; label: string; icon: PhosphorIcon }[] = [
  { to: "/admin/permisos", label: "Permisos y autorizaciones", icon: ClipboardText },
  { to: "/admin/departamentos", label: "Departamentos", icon: Buildings },
  { to: "/admin/empleados", label: "Empleados", icon: UsersThree },
  { to: "/admin/reportes", label: "Reportes", icon: ChartBar },
];

function navClass({ isActive }: { isActive: boolean }) {
  return `flex items-center gap-2 px-3 py-2 text-[13px] rounded-md transition-colors ${
    isActive
      ? "bg-accent/[0.14] text-text shadow-[inset_0_0_0_1px_rgb(var(--color-accent)/0.35)] [&>svg]:text-accent"
      : "text-text-muted hover:text-text hover:bg-text/[0.04]"
  }`;
}

const menuItemClass = "flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-[13px] text-text hover:bg-text/[0.06] transition-colors";

function UserMenu({ enRutaAdmin, puedeVerAdmin }: { enRutaAdmin: boolean; puedeVerAdmin: boolean }) {
  const { signOut } = useAuth();
  const me = getCurrentEmployee();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!wrapperRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") { setOpen(false); triggerRef.current?.focus(); }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div ref={wrapperRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((value) => !value)}
        className="flex items-center gap-2 text-sm text-text-muted hover:text-text transition-colors"
        aria-expanded={open}
        aria-controls="user-menu"
        aria-label="Menú de usuario"
      >
        <span className="h-[28px] w-[28px] rounded-full bg-accent text-accent-on text-xs font-medium flex items-center justify-center" aria-hidden="true">
          {me.nombre[0]}
        </span>
        <span className="hidden md:inline">{me.nombre}</span>
        <CaretDown size={14} aria-hidden="true" />
      </button>
      {open ? (
        <div id="user-menu" className="absolute right-0 top-full z-40 mt-2 w-64 rounded-lg border border-border-input/60 bg-surface p-1.5 shadow-lg">
          <div className="px-3 py-2">
            <p className="truncate text-[13px] font-medium text-text">{me.nombre}</p>
            {me.puesto ? <p className="truncate text-xs text-text-muted">{me.puesto}</p> : null}
          </div>
          <div className="my-1 border-t border-border" />
          {puedeVerAdmin ? (
            <button
              type="button"
              onClick={() => { setOpen(false); navigate(enRutaAdmin ? "/" : "/admin/permisos"); }}
              className={menuItemClass}
            >
              {enRutaAdmin ? <House size={16} aria-hidden="true" /> : <Buildings size={16} aria-hidden="true" />}
              {enRutaAdmin ? "Volver a mi portal" : "Ir al panel de administración"}
            </button>
          ) : null}
          <BoringButton className={menuItemClass} />
          <button type="button" onClick={() => signOut()} className={`${menuItemClass} !text-danger`}>
            <SignOut size={16} aria-hidden="true" /> Cerrar sesión
          </button>
        </div>
      ) : null}
    </div>
  );
}

export function Layout() {
  const me = getCurrentEmployee();
  // El rol real del empleado autenticado (getCurrentEmployee, ver
  // RequireAuth) es lo único que decide qué de /admin/* es alcanzable.
  // rh_admin administra todo (departamentos, empleados, todas las
  // solicitudes); un aprobador nombrado en alguna cadena sin ser rh_admin
  // solo entra a ver y resolver lo que le toca a él en "Permisos y
  // autorizaciones" — no departamentos ni empleados.
  const puedeAdministrar = me.role === "rh_admin";
  const puedeVerAdmin = puedeAdministrar || isApprover(me.id);
  const navigate = useNavigate();
  const location = useLocation();
  const enRutaAdmin = location.pathname.startsWith("/admin");
  const enRutaSoloAdmin = location.pathname.startsWith("/admin/departamentos")
    || location.pathname.startsWith("/admin/empleados");
  const vista = enRutaAdmin && puedeVerAdmin ? "admin" : "empleado";
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});
  const isGroupOpen = (label: string) => openGroups[label] ?? true;
  const toggleGroup = (label: string) => setOpenGroups((s) => ({ ...s, [label]: !isGroupOpen(label) }));
  const [mobileOpen, setMobileOpen] = useState(false);
  const [theme, setThemeState] = useState<Theme>(getTheme);
  const toggleTheme = () => {
    const next: Theme = theme === "dark" ? "light" : "dark";
    setTheme(next);
    setThemeState(next);
  };

  useEffect(() => {
    const sinPermiso = enRutaAdmin && (enRutaSoloAdmin ? !puedeAdministrar : !puedeVerAdmin);
    if (sinPermiso) navigate("/", { replace: true });
  }, [enRutaAdmin, enRutaSoloAdmin, puedeAdministrar, puedeVerAdmin, navigate]);

  const adminLinksVisibles = puedeAdministrar ? adminLinks : adminLinks.filter((l) => l.to === "/admin/permisos");

  const aprobacionesPendientes = puedeVerAdmin ? contarMisAprobacionesPendientes() : 0;
  const vacacionesPorVencer = contarVacacionesPorVencer(me.id);
  const totalNotificaciones = aprobacionesPendientes + vacacionesPorVencer;

  const nav = vista === "admin" ? (
    <nav className="flex-1 px-2 space-y-1 overflow-y-auto">
      {adminLinksVisibles.map((l) => (
        <NavLink key={l.to} to={l.to} className={navClass} onClick={() => setMobileOpen(false)}>
          <l.icon size={18} /> {l.label}
        </NavLink>
      ))}
    </nav>
  ) : (
    <nav className="flex-1 px-2 space-y-1 overflow-y-auto">
      <NavLink to="/" end className={navClass} onClick={() => setMobileOpen(false)}>
        <House size={18} /> Inicio
      </NavLink>
      {operacionGroups.map((g) => (
        <div key={g.label}>
          <button
            className="w-full flex items-center justify-between px-4 py-2 text-sm text-text-muted hover:text-text transition-colors"
            aria-expanded={isGroupOpen(g.label)}
            onClick={() => toggleGroup(g.label)}
          >
            {g.label}
            {isGroupOpen(g.label) ? <CaretDown size={14} aria-hidden="true" /> : <CaretRight size={14} aria-hidden="true" />}
          </button>
          {isGroupOpen(g.label) ? (
            <div className="pl-2 space-y-1">
              {g.links.map((l) => (
                <NavLink key={l.to} to={l.to} className={navClass} onClick={() => setMobileOpen(false)}>
                  <l.icon size={18} /> {l.label}
                </NavLink>
              ))}
            </div>
          ) : null}
        </div>
      ))}
      <NavLink to="/perfil" className={navClass} onClick={() => setMobileOpen(false)}>
        <UserCircle size={18} /> Mi perfil
      </NavLink>
    </nav>
  );

  return (
    <div className="min-h-screen flex">
      {mobileOpen ? (
        <div
          className="fixed inset-0 z-30 bg-bg/70 md:hidden"
          onClick={() => setMobileOpen(false)}
          aria-hidden="true"
        />
      ) : null}

      <aside
        className={`glass-bar w-64 shrink-0 border-r flex flex-col fixed inset-y-0 left-0 z-40 transition-transform md:static md:translate-x-0 ${
          mobileOpen ? "translate-x-0" : "-translate-x-full"
        }`}
        aria-label="Navegación principal"
      >
        <div className="relative px-6 py-5 flex items-center justify-center">
          <div className="flex flex-col items-center gap-1 min-w-0">
            <Logo className="h-5 w-auto object-contain" />
            <span className="text-sm font-medium text-text-muted leading-tight">
              Portal RH{vista === "admin" ? " · Admin" : ""}
            </span>
          </div>
          <button
            className="md:hidden absolute right-6 text-text-muted hover:text-text"
            onClick={() => setMobileOpen(false)}
            aria-label="Cerrar menú"
          >
            <X size={20} />
          </button>
        </div>
        {nav}
      </aside>

      <div className="flex-1 flex flex-col min-w-0">
        <header className="glass-bar sticky top-0 z-20 h-[56px] border-b flex items-center justify-between px-4 md:px-6 gap-3">
          <button
            className="md:hidden text-text-muted hover:text-text"
            onClick={() => setMobileOpen(true)}
            aria-label="Abrir menú"
          >
            <List size={20} />
          </button>

          <div className="ml-auto flex items-center gap-3">
            <button
              onClick={toggleTheme}
              className="text-text-muted hover:text-text transition-colors"
              aria-label={theme === "dark" ? "Cambiar a modo claro" : "Cambiar a modo oscuro"}
              title={theme === "dark" ? "Modo claro" : "Modo oscuro"}
            >
              {theme === "dark" ? <Sun size={18} /> : <Moon size={18} />}
            </button>

            {totalNotificaciones > 0 ? (
              <button
                onClick={() => navigate(aprobacionesPendientes > 0 ? "/admin/permisos" : "/")}
                className="relative text-text-muted hover:text-text transition-colors"
                aria-label={`${totalNotificaciones} pendientes`}
                title={[
                  aprobacionesPendientes > 0 ? `${aprobacionesPendientes} aprobación(es) pendiente(s)` : null,
                  vacacionesPorVencer > 0 ? `${vacacionesPorVencer} período(s) de vacaciones por vencer` : null,
                ].filter(Boolean).join(" · ")}
              >
                <Bell size={18} />
                <span className="absolute -top-1 -right-1 h-4 min-w-4 px-1 rounded-full bg-danger text-accent-on text-[10px] font-medium tabular-nums flex items-center justify-center">
                  {totalNotificaciones}
                </span>
              </button>
            ) : null}

            <UserMenu enRutaAdmin={enRutaAdmin} puedeVerAdmin={puedeVerAdmin} />
          </div>
        </header>
        <main className="flex-1 p-6 md:p-8 max-w-[1440px] w-full mx-auto">
          <Suspense fallback={<p className="text-text-muted">Cargando…</p>}>
            <Outlet />
          </Suspense>
        </main>
      </div>
    </div>
  );
}
