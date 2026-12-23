import { useDispatch, useSelector } from "react-redux";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { toggleTheme } from "../features/theme/themeSlice.js";
import { logoutUser } from "../features/auth/authSlice.js";
import { homeFor, navFor } from "../navigation.js";
import InstallAppButton from "./InstallAppButton.jsx";
import NotificationsMenu from "./NotificationsMenu.jsx";
import Popover from "./Popover.jsx";

export default function Navbar() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const user = useSelector((s) => s.auth.user);
  const mode = useSelector((s) => s.theme.mode);

  const onLogout = async () => {
    await dispatch(logoutUser());
    navigate("/login");
  };

  const section = navFor(user?.role).groups.find((g) => g.links.some((l) => l.to === pathname))?.label;
  const initials = `${user?.firstName?.[0] || ""}${user?.lastName?.[0] || ""}`.toUpperCase();

  return (
    <header className="topbar">
      <Link to={homeFor(user?.role)} className="topbar-brand">
        <span className="brand-badge brand-badge-sm">
          <i className="bi bi-heart-pulse" aria-hidden="true" />
        </span>
        <span className="brand-name">FitZone</span>
      </Link>
      <span className="topbar-section text-muted small">{section}</span>

      <div className="d-flex align-items-center gap-1">
        <InstallAppButton />
        <NotificationsMenu />
        <Popover label="Account menu" trigger={<span className="avatar">{initials}</span>}>
          {(close) => (
            <>
              <div className="px-3 py-3 border-bottom">
                <div className="fw-semibold text-truncate">
                  {user?.firstName} {user?.lastName}
                </div>
                <div className="small text-muted text-truncate">{user?.email}</div>
              </div>
              <Link to="/profile" className="menu-item" onClick={close}>
                <i className="bi bi-person" aria-hidden="true" />
                Profile
              </Link>
              <button type="button" className="menu-item" onClick={() => dispatch(toggleTheme())}>
                <i className={`bi ${mode === "dark" ? "bi-sun" : "bi-moon-stars"}`} aria-hidden="true" />
                {mode === "dark" ? "Use light theme" : "Use dark theme"}
              </button>
              <button type="button" className="menu-item border-top" onClick={onLogout}>
                <i className="bi bi-box-arrow-right" aria-hidden="true" />
                Log out
              </button>
            </>
          )}
        </Popover>
      </div>
    </header>
  );
}
