import { Link, NavLink } from "react-router-dom";
import { useSelector } from "react-redux";
import { homeFor, navFor } from "../navigation.js";

// Desktop navigation. Phones and tablets use TabBar instead.
export default function Sidebar() {
  const role = useSelector((s) => s.auth.user?.role);
  return (
    <aside className="sidebar">
      <Link to={homeFor(role)} className="sidebar-brand">
        <span className="brand-badge brand-badge-sm">
          <i className="bi bi-heart-pulse" aria-hidden="true" />
        </span>
        <span className="brand-name">FitZone Gym</span>
      </Link>
      <nav aria-label="Main">
        {navFor(role).groups.map((g) => (
          <div key={g.label} className="sidebar-group">
            <div className="sidebar-group-label">{g.label}</div>
            {g.links.map((l) => (
              <NavLink key={l.to} to={l.to} end className="sidebar-link">
                <i className={`bi ${l.icon}`} aria-hidden="true" />
                {l.label}
              </NavLink>
            ))}
          </div>
        ))}
      </nav>
    </aside>
  );
}
