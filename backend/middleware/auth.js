const jwt = require("jsonwebtoken");
const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();

const JWT_SECRET = process.env.JWT_SECRET || "vnos";

console.log("middleware/auth: JWT_SECRET:", JWT_SECRET);

const roleMap = {
    "Администратор": "admin",
    "администратор": "admin",
    "Полиция": "police",
    "Социальная сфера": "social",
    "Социальная служба": "social",
    "Образование": "school",
    "Здравоохранение": "health",
    "Школа": "school",
    "Район": "district",
    "Мобильная группа": "mobile",
    "Регион": "regional",
    "ADMIN": "admin",
    "REGIONAL": "regional",
    "DISTRICT": "district",
    "SCHOOL": "school",
    "MOBILE": "mobile",
    "POLICE": "police",
    "HEALTH": "health",
};

const verifyToken = (req, res, next) => {
    const authHeader = req.headers.authorization;
    console.log("verifyToken: authHeader:", authHeader);

    if (!authHeader || !authHeader.startsWith("Bearer ")) {
        console.log("verifyToken: No token provided or invalid format");
        return res.status(401).json({ message: "No token provided or invalid format" });
    }

    const token = authHeader.split(" ")[1];
    console.log("verifyToken: token:", token);

    try {
        const decoded = jwt.verify(token, JWT_SECRET);
        console.log("verifyToken: decoded:", decoded);

        const normalizedRole = roleMap[decoded.role] || decoded.role.toLowerCase();
        req.user = { ...decoded, role: normalizedRole };
        console.log("verifyToken: normalizedRole:", normalizedRole, "req.user:", req.user);

        next();
    } catch (error) {
        console.error("verifyToken error:", error.name, error.message);
        return res.status(401).json({ message: "Invalid token", error: error.message });
    }
};

const isAdmin = (req, res, next) => {
    console.log("isAdmin: req.user:", req.user);
    if (req.user.role !== "admin") {
        console.log("isAdmin: Requires admin role, current role:", req.user.role);
        return res.status(403).json({ message: "Requires admin role" });
    }
    next();
};

const hasRegionalAccess = (req, res, next) => {
    console.log("hasRegionalAccess: req.user:", req.user);
    if (["admin", "regional"].includes(req.user.role)) {
        return next();
    }
    return res.status(403).json({ message: "Requires regional access" });
};

const hasDistrictAccess = (req, res, next) => {
    console.log("hasDistrictAccess: req.user:", req.user);
    if (["admin", "regional", "district"].includes(req.user.role)) {
        return next();
    }
    return res.status(403).json({ message: "Requires district access" });
};

const checkRegionAccess = async (req, res, next) => {
    try {
        console.log("checkRegionAccess: req.user:", req.user);
        if (req.user.role === "admin") {
            return next();
        }

        const user = await prisma.user.findUnique({
            where: { id: req.user.id },
        });

        if (!user) {
            return res.status(404).json({ message: "User not found" });
        }

        if (req.user.role === "regional") {
            if (!user.region) {
                return res.status(403).json({ message: "User has no assigned region" });
            }
            req.userRegion = user.region;
            return next();
        }

        if (req.user.role === "district") {
            if (!user.district) {
                return res.status(403).json({ message: "User has no assigned district" });
            }
            req.userRegion = user.region;
            req.userDistrict = user.district;
            return next();
        }

        if (["school", "mobile", "police", "health", "social"].includes(req.user.role)) {
            if (!user.region) { // Проверяем только region
                return res.status(403).json({ message: "User has no assigned region" });
            }
            req.userRegion = user.region;
            req.userDistrict = user.district || null; // District может быть null
            req.userCity = user.city || null; // City может быть null
            return next();
        }

        return res.status(403).json({ message: "Insufficient permissions" });
    } catch (error) {
        console.error("Error in checkRegionAccess middleware:", error);
        return res.status(500).json({ message: "Server error" });
    }
};

const filterFamiliesByAccess = async (req, res, next) => {
  try {
    console.log("filterFamiliesByAccess: req.user:", req.user)
    if (req.user.role === "admin") {
      req.familyFilter = {}
      return next()
    }

    const user = await prisma.user.findUnique({
      where: { id: req.user.id },
    })

    if (!user) {
      return res.status(404).json({ message: "User not found" })
    }

    const { region, city, district } = req.query

    // Build the family filter based on user access
    req.familyFilter = {
      region: user.region,
    }
    if (user.city) {
      req.familyFilter.city = user.city
    }
    if (user.district) {
      req.familyFilter.district = user.district
    }

    // Validate query parameters against user access
    if (region && region !== "all" && region !== user.region) {
      return res.status(403).json({ message: "You do not have access to the specified region" })
    }
    if (city && user.city && city !== user.city) {
      return res.status(403).json({ message: "You do not have access to the specified city" })
    }
    if (district && user.district && district !== user.district) {
      return res.status(403).json({ message: "You do not have access to the specified district" })
    }

    console.log("filterFamiliesByAccess: familyFilter:", req.familyFilter)
    next()
  } catch (error) {
    console.error("Error in filterFamiliesByAccess middleware:", error)
    return res.status(500).json({ message: "Server error" })
  }
}

module.exports = {
    verifyToken,
    isAdmin,
    hasRegionalAccess,
    hasDistrictAccess,
    checkRegionAccess,
    filterFamiliesByAccess,
};