const loginForm = document.getElementById("loginForm");
const message = document.getElementById("message");
const loginBtn = document.getElementById("loginBtn");

const togglePassword = document.getElementById("togglePassword");
const passwordInput = document.getElementById("password");

const users = [
  {
    role: "staff",
    username: "staff1",
    email: "staff@mcafe.com",
    password: "staff123"
  },
  {
    role: "admin",
    username: "admin1",
    email: "admin@mcafe.com",
    password: "admin123"
  }
];

/* PASSWORD TOGGLE */
togglePassword.addEventListener("mouseenter", () => {
  passwordInput.type = "text";
});

togglePassword.addEventListener("mouseleave", () => {
  passwordInput.type = "password";
});

togglePassword.addEventListener("click", () => {
  if (passwordInput.type === "password") {
    passwordInput.type = "text";
    togglePassword.textContent = "Hide";
  } else {
    passwordInput.type = "password";
    togglePassword.textContent = "Show";
  }
});

/* LOGIN LOGIC */
loginForm.addEventListener("submit", function (e) {
  e.preventDefault();

  const email = document.getElementById("email").value.trim();
  const password = passwordInput.value.trim();

  message.textContent = "";
  message.className = "";

  if (!email || !password) {
    message.textContent = "Please fill in all fields.";
    message.classList.add("error");
    return;
  }

  loginBtn.textContent = "Logging in...";
  loginBtn.classList.add("loading");
  loginBtn.disabled = true;

  setTimeout(() => {
    const validUser = users.find(
      user =>
        (user.email === email || user.username === email) &&
        user.password === password
    );

    if (!validUser) {
      message.textContent = "Invalid email or password.";
      message.classList.add("error");

      passwordInput.value = "";
      passwordInput.focus();
      passwordInput.type = "password";
      togglePassword.textContent = "Show";

      loginBtn.textContent = "Login";
      loginBtn.classList.remove("loading");
      loginBtn.disabled = false;
      return;
    }

    message.textContent = "Login successful. Redirecting...";
    message.classList.add("success");

    setTimeout(() => {
      if (validUser.role === "staff") {
        window.location.href = "staff-dashboard.html";
      } else if (validUser.role === "admin") {
        window.location.href = "admin-dashboard.html";
      }
    }, 700);

  }, 900);
});
