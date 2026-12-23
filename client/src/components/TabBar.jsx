import { useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { useSelector } from "react-redux";
import Modal from "./Modal.jsx";
import { navFor } from "../navigation.js";

// Bottom navigation for phones and tablets. "More" lists every page by group.
export default function TabBar() {
  const nav = navFor(useSelector((s) => s.auth.user?.role));
  const { pathname } = useLocation();
  const [showMore, setShowMore] = useState(false);
  const underMore = nav.groups.some((g) => g.links.some((l) => l.to === pathname)) && !nav.tabs.some((t) => t.to === pathname);

  return (
    <>
      <nav className="tabbar" aria-label="Main">
        {nav.tabs.map((t) => (
          <NavLink key={t.to} to={t.to} end className={`tabbar-item ${t.main ? "tabbar-item-main" : ""}`}>
            <span className="tabbar-icon">
              <i className={`bi ${t.icon}`} aria-hidden="true" />
            </span>
            {t.label}
          </NavLink>
        ))}
        {nav.more && (
          <button
            type="button"
            className={`tabbar-item ${underMore ? "active" : ""}`}
            aria-haspopup="dialog"
            onClick={() => setShowMore(true)}
          >
            <span className="tabbar-icon">
              <i className="bi bi-three-dots" aria-hidden="true" />
            </span>
            More
          </button>
        )}
      </nav>
      {showMore && (
        <Modal title="All pages" size="sm" onClose={() => setShowMore(false)}>
          {nav.groups.map((g) => (
            <div key={g.label} className="mb-3">
              <div className="small fw-semibold text-muted px-3 mb-1">{g.label}</div>
              {g.links.map((l) => (
                <NavLink key={l.to} to={l.to} end className="menu-item rounded-3" onClick={() => setShowMore(false)}>
                  <i className={`bi ${l.icon}`} aria-hidden="true" />
                  {l.label}
                </NavLink>
              ))}
            </div>
          ))}
        </Modal>
      )}
    </>
  );
}
