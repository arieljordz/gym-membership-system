import { useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { toast } from "react-toastify";
import api, { getErrorMessage } from "../../api/axios.js";
import { updateUser } from "../../features/auth/authSlice.js";

const emptyPassword = { currentPassword: "", newPassword: "" };

export default function Profile() {
  const dispatch = useDispatch();
  const user = useSelector((s) => s.auth.user);
  const [form, setForm] = useState({
    firstName: user.firstName || "",
    lastName: user.lastName || "",
    gender: user.gender || "other",
    birthdate: user.birthdate ? String(user.birthdate).slice(0, 10) : "",
    contactNumber: user.contactNumber || "",
    address: user.address || "",
  });
  const [pwd, setPwd] = useState(emptyPassword);
  const [saving, setSaving] = useState(false);
  const [changing, setChanging] = useState(false);

  const field = (name) => ({
    id: `profile-${name}`,
    name,
    value: form[name],
    onChange: (e) => setForm({ ...form, [name]: e.target.value }),
  });
  const pwdField = (name) => ({
    id: `profile-${name}`,
    type: "password",
    className: "form-control",
    value: pwd[name],
    onChange: (e) => setPwd({ ...pwd, [name]: e.target.value }),
    required: true,
  });

  const saveProfile = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const { data } = await api.patch("/users/me", form);
      dispatch(updateUser(data.data.user));
      toast.success("Profile updated");
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const changePassword = async (e) => {
    e.preventDefault();
    setChanging(true);
    try {
      const { data } = await api.post("/users/change-password", pwd);
      // Other devices were signed out; this one gets a fresh session.
      if (data.data?.accessToken) localStorage.setItem("accessToken", data.data.accessToken);
      if (data.data?.refreshToken) localStorage.setItem("refreshToken", data.data.refreshToken);
      toast.success(data.message);
      setPwd(emptyPassword);
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setChanging(false);
    }
  };

  return (
    <>
      <h1 className="page-title mb-3">Profile</h1>
      <div className="row g-4 align-items-start">
        <div className="col-lg-7">
          <form onSubmit={saveProfile} className="card border-0 shadow-sm">
            <div className="card-body">
              <h2 className="h4 mb-3">Personal details</h2>
              <div className="row g-3">
                <div className="col-sm-6">
                  <label className="form-label" htmlFor="profile-firstName">
                    First name
                  </label>
                  <input className="form-control" {...field("firstName")} autoComplete="given-name" required />
                </div>
                <div className="col-sm-6">
                  <label className="form-label" htmlFor="profile-lastName">
                    Last name
                  </label>
                  <input className="form-control" {...field("lastName")} autoComplete="family-name" required />
                </div>
                <div className="col-sm-6">
                  <label className="form-label" htmlFor="profile-gender">
                    Gender
                  </label>
                  <select className="form-select" {...field("gender")}>
                    <option value="male">Male</option>
                    <option value="female">Female</option>
                    <option value="other">Other</option>
                  </select>
                </div>
                <div className="col-sm-6">
                  <label className="form-label" htmlFor="profile-birthdate">
                    Birthdate
                  </label>
                  <input type="date" className="form-control" {...field("birthdate")} autoComplete="bday" />
                </div>
                <div className="col-sm-6">
                  <label className="form-label" htmlFor="profile-contactNumber">
                    Contact number
                  </label>
                  <input type="tel" className="form-control" {...field("contactNumber")} autoComplete="tel" />
                </div>
                <div className="col-sm-6">
                  <label className="form-label" htmlFor="profile-email">
                    Email
                  </label>
                  <input
                    id="profile-email"
                    className="form-control"
                    value={user.email}
                    readOnly
                    aria-describedby="profile-email-help"
                  />
                  <div className="form-text" id="profile-email-help">
                    You sign in with this, so it can't be changed here.
                  </div>
                </div>
                <div className="col-12">
                  <label className="form-label" htmlFor="profile-address">
                    Address
                  </label>
                  <input className="form-control" {...field("address")} autoComplete="street-address" />
                </div>
              </div>
              <button className="btn btn-primary mt-4" disabled={saving}>
                <i className="bi bi-check-lg me-2" aria-hidden="true" />
                {saving ? "Saving..." : "Save changes"}
              </button>
            </div>
          </form>
        </div>

        <div className="col-lg-5">
          <form onSubmit={changePassword} className="card border-0 shadow-sm">
            <div className="card-body">
              <h2 className="h4 mb-3">Change password</h2>
              {/* Tells password managers which account this is. */}
              <input type="text" autoComplete="username" value={user.email} readOnly hidden />
              <div className="mb-3">
                <label className="form-label" htmlFor="profile-currentPassword">
                  Current password
                </label>
                <input {...pwdField("currentPassword")} autoComplete="current-password" />
              </div>
              <div className="mb-3">
                <label className="form-label" htmlFor="profile-newPassword">
                  New password
                </label>
                <input
                  {...pwdField("newPassword")}
                  autoComplete="new-password"
                  minLength={8}
                  aria-describedby="profile-newPassword-help"
                />
                <div className="form-text" id="profile-newPassword-help">
                  At least 8 characters. Your other devices will be signed out.
                </div>
              </div>
              <button className="btn btn-outline-secondary" disabled={changing}>
                <i className="bi bi-key me-2" aria-hidden="true" />
                {changing ? "Updating..." : "Update password"}
              </button>
            </div>
          </form>
        </div>
      </div>
    </>
  );
}
