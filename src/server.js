require("dotenv").config();
const path = require("path");
const express = require("express");
const cors = require("cors");
const { connectDB, mongoose } = require("./config/db");

const publicRoutes = require("./routes/publicRoutes");
const authRoutes = require("./routes/authRoutes");
const userRoutes = require("./routes/userRoutes");
const agentRoutes = require("./routes/agentRoutes");
const adminRoutes = require("./routes/adminRoutes");
const featureRoutes = require("./routes/featureRoutes");

const app = express();
const PORT = Number(process.env.PORT || 5000);

app.use(
  cors({
    origin: true,
    credentials: true,
  }),
);
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true, limit: "10mb" }));

// Serve uploaded images/files locally
app.use("/uploads", express.static(path.join(__dirname, "..", "uploads")));

// Health check
app.get("/api/health", (_req, res) => {
  const ready = mongoose.connection.readyState === 1;
  res.status(ready ? 200 : 500).json({
    status: ready ? "ok" : "error",
    db: ready ? `mongodb:${mongoose.connection.name}` : "disconnected",
  });
});

// Mount API routes
app.use("/api", publicRoutes);
app.use("/api", featureRoutes);
app.use("/api/auth", authRoutes);
app.use("/api/user", userRoutes);
app.use("/api/agent", agentRoutes);
app.use("/api/admin", adminRoutes);

// Global error handler
app.use((err, _req, res, _next) => {
  console.error("[Backend Error]", err);
  res.status(err.status || 500).json({
    error: err.message || "Internal Server Error",
  });
});

connectDB()
  .then(() => {
    app.listen(PORT, () => {
      console.log(
        `Pahadi Uncle Node.js (MongoDB) Backend running on http://localhost:${PORT}`,
      );
    });
  })
  .catch((err) => {
    console.error("Failed to connect to MongoDB:", err);
    process.exit(1);
  });
