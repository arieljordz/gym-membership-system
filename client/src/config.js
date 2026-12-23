// Where members send online payments. Shown in the payment steps on the Plans
// page. While this list is empty, members are told to ask the front desk.
// Example:
//   { method: "gcash", name: "Juan D.", number: "0917 123 4567" }
// `method` is one of PAYMENT_METHODS in utils/constants.js.
export const PAYMENT_ACCOUNTS = [{ method: "gcash", name: "Ariel P. Sueno", number: "0915 957 6151" }];

// Test accounts anyone can use, shown on the login page.
// BEFORE OPENING TO REAL MEMBERS: empty this list (`[]`) to hide the panel, and
// change these passwords or disable the accounts. Hiding them is not enough.
export const DEMO_ACCOUNTS = [
  { role: "Member", email: "suenoariel@gmail.com", password: "Member@123" },
  { role: "Staff", email: "apsueno@gmail.com", password: "Staff@12345" },
  { role: "Admin", email: "arieljordz@gmail.com", password: "Admin@12345" },
];
