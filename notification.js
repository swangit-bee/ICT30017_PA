const notificationFeed = document.getElementById("notificationFeed");
const clearBtn = document.getElementById("clearBtn");

const notificationData = {
  customer: {
    title: "Customer Notification",
    message: "Order #MC1024 is ready for pickup at M Café, Borneo Atrium.",
    type: "customer"
  },
  staff: {
    title: "Staff Notification",
    message: "New order received. Please check the active order queue.",
    type: "staff"
  },
  admin: {
    title: "Admin Notification",
    message: "Scheduled group order requires approval before confirmation.",
    type: "admin"
  },
  queue: {
    title: "Busy Queue Alert",
    message: "Current queue is busy. Staff should monitor preparation time.",
    type: "queue"
  },
  sms: {
    title: "SMS Notification",
    message: "SMS notification has been sent to the customer phone number.",
    type: "sms"
  }
};

function getCurrentTime() {
  const now = new Date();

  return now.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit"
  });
}

function addNotification(category) {
  const data = notificationData[category];

  const notificationCard = document.createElement("div");
  notificationCard.className = `notification-card ${data.type}`;

  notificationCard.innerHTML = `
    <div class="notification-bar"></div>

    <div class="notification-content">
      <h3>${data.title}</h3>
      <p>${data.message}</p>
    </div>

    <div class="notification-time">
      ${getCurrentTime()}
    </div>
  `;

  notificationFeed.prepend(notificationCard);
}

clearBtn.addEventListener("click", function () {
  notificationFeed.innerHTML = "";
});

window.addEventListener("load", function () {
  addNotification("staff");
  addNotification("admin");
  addNotification("customer");
});