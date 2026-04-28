const loginForm = document.getElementById("loginForm");
const message = document.getElementById("message");

const togglePassword = document.getElementById("togglePassword");
const passwordInput = document.getElementById("password");

const users = [
  {
    role: "staff",
    username: "staff1",
    password: "staff123"
  },
  {
    role: "admin",
    username: "admin1",
    password: "admin123"
  }
];

/* Show password while hovering */
togglePassword.addEventListener("mouseenter", function () {
  passwordInput.type = "text";
});

togglePassword.addEventListener("mouseleave", function () {
  passwordInput.type = "password";
});

/* Mobile support */
togglePassword.addEventListener("touchstart", function () {
  passwordInput.type = "text";
});

togglePassword.addEventListener("touchend", function () {
  passwordInput.type = "password";
});

loginForm.addEventListener("submit", function (event) {
  event.preventDefault();

  const role = document.getElementById("role").value;
  const username = document.getElementById("username").value.trim();
  const password = passwordInput.value.trim();

  message.textContent = "";
  message.className = "";

  /* Empty field validation */
  if (!role || !username || !password) {
    message.textContent = "Please fill in all fields.";
    message.classList.add("error");
    return;
  }

  /* Check user credentials */
  const validUser = users.find(user =>
    user.role === role &&
    user.username === username &&
    user.password === password
  );

  /* Invalid login */
  if (!validUser) {
    message.textContent = "Incorrect role, username, or password.";
    message.classList.add("error");

    /* Reset password field */
    passwordInput.value = "";
    passwordInput.type = "password";
    passwordInput.focus();

    return;
  }

  /* Successful login */
  message.textContent = "Login successful. Redirecting...";
  message.classList.add("success");

  setTimeout(() => {
    if (role === "staff") {
      window.location.href = "staff-dashboard.html";
    } else {
      window.location.href = "admin-dashboard.html";
    }
  }, 900);
});