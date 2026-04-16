const { PrismaClient } = require("@prisma/client")
const prisma = new PrismaClient()
const ExcelJS = require("exceljs")
const path = require("path")
const fs = require("fs")
const { Parser } = require("json2csv")
const PDFDocument = require("pdfkit")

const generateFamiliesReport = async (req, res) => {
  try {
    const { format = "excel", region, city, district, startDate, endDate, search } = req.query
    const filter = req.familyFilter || {}

    // Apply region, city, or district filters
    if (region && region !== "all") {
      filter.region = region
      if (city) {
        filter.city = city
        delete filter.district
      } else if (district) {
        filter.district = district
        delete filter.city
      }
    } else {
      if (city || district) {
        return res.status(400).json({ message: "City or district cannot be specified without a region" })
      }
    }

    if (startDate || endDate) {
      filter.registrationDate = {}
      if (startDate) filter.registrationDate.gte = new Date(startDate)
      if (endDate) filter.registrationDate.lte = new Date(endDate)
    }

    if (search) {
      const matchingFamilies = await prisma.familyMember.findMany({
        where: {
          documentNumber: { contains: search, mode: "insensitive" },
        },
        select: { familyId: true },
      })
      const familyIds = matchingFamilies.map((m) => m.familyId)

      filter.OR = [
        { familyName: { contains: search, mode: "insensitive" } },
        { id: { in: familyIds } },
        { caseNumber: { contains: search, mode: "insensitive" } },
      ]
    }

    const families = await prisma.family.findMany({
      where: filter,
      include: {
        createdBy: { select: { fullName: true } },
        updatedBy: { select: { fullName: true } },
      },
      orderBy: { registrationDate: "desc" },
    })

    const familyIds = families.map((f) => f.id)
    const memberCounts = await prisma.familyMember.groupBy({
      by: ["familyId"],
      where: { familyId: { in: familyIds } },
      _count: { _all: true },
    })
    const supportCounts = await prisma.supportMeasure.groupBy({
      by: ["familyId"],
      where: { familyId: { in: familyIds } },
      _count: { _all: true },
    })

    const memberCountMap = new Map(memberCounts.map((mc) => [mc.familyId, mc._count._all]))
    const supportCountMap = new Map(supportCounts.map((sc) => [sc.familyId, sc._count._all]))
    families.forEach((family) => {
      family._count = {
        members: memberCountMap.get(family.id) || 0,
        supportMeasures: supportCountMap.get(family.id) || 0,
      }
    })

    console.log(
      "Families:",
      JSON.stringify(
        families.map((f) => ({
          id: f.id,
          caseNumber: f.caseNumber,
          familyName: f.familyName,
          region: f.region,
          city: f.city,
          district: f.district,
          membersCount: f._count.members,
        })),
        null,
        2,
      ),
    )

    if (families.length === 0) {
      console.warn(`No families found for query: region=${region}, city=${city}, district=${district}, search=${search}`)
      return res.status(404).json({ message: "No families found matching the criteria" })
    }

    console.log(`Found ${families.length} families matching query: region=${region}, city=${city}, district=${district}, search=${search || "all"}`)

    const timestamp = new Date().toISOString().replace(/[:.]/g, "-")
    const filename = `families-report-${timestamp}`

    switch (format.toLowerCase()) {
      case "excel":
        const workbook = new ExcelJS.Workbook()
        const worksheet = workbook.addWorksheet("Families Report")

        worksheet.columns = [
          { header: "Номер дела", key: "caseNumber", width: 15 },
          { header: "Название семьи", key: "familyName", width: 20 },
          { header: "Адрес проживания", key: "address", width: 30 },
          { header: "Адрес прописки", key: "registrationAddress", width: 30 },
          { header: "Регион", key: "region", width: 15 },
          { header: "Район", key: "district", width: 15 },
          { header: "Город", key: "city", width: 15 },
          { header: "Статус", key: "status", width: 15 },
          { header: "Уровень риска", key: "riskLevel", width: 15 },
          { header: "Факторы риска", key: "riskFactors", width: 30 },
          { header: "Дата регистрации", key: "registrationDate", width: 20 },
          { header: "Последнее обновление", key: "lastUpdate", width: 20 },
          { header: "Активно", key: "isActive", width: 10 },
          { header: "Причина неактивности", key: "inactiveReason", width: 30 },
          { header: "Примечания", key: "notes", width: 30 },
          { header: "Дети", key: "children", width: 10 },
          { header: "Причина установки", key: "settingReason", width: 20 },
          { header: "Статус проверки", key: "inspectionStatus", width: 20 },
          { header: "Тип семьи", key: "familyType", width: 15 },
          { header: "Тип жилья", key: "housingType", width: 15 },
          { header: "Занятость", key: "employment", width: 20 },
          { header: "Место работы", key: "workplace", width: 20 },
          { header: "Причина ТЖС", key: "tzhsReason", width: 20 },
          { header: "Причина НБ", key: "nbReason", width: 20 },
          { header: "Доход семьи", key: "familyIncome", width: 15 },
          { header: "Нуждается в поддержке", key: "needsSupport", width: 15 },
          { header: "Нуждается в образовании", key: "needsEducation", width: 15 },
          { header: "Нуждается в медицинской помощи", key: "needsHealth", width: 15 },
          { header: "Нуждается в полиции", key: "needsPolice", width: 15 },
          { header: "Имеет инвалидность", key: "hasDisability", width: 15 },
          { header: "Контактный телефон", key: "contactPhone", width: 15 },
          { header: "Контактный email", key: "contactEmail", width: 20 },
          { header: "Источник дохода", key: "incomeSource", width: 20 },
          { header: "Ежемесячный доход", key: "monthlyIncome", width: 15 },
          { header: "Социальные льготы", key: "socialBenefits", width: 30 },
          { header: "Источник направления", key: "referralSource", width: 20 },
          { header: "Основной язык", key: "primaryLanguage", width: 15 },
          { header: "Требуется переводчик", key: "hasInterpreterNeeded", width: 15 },
          { header: "Количество членов", key: "membersCount", width: 15 },
          { header: "Количество мер поддержки", key: "supportCount", width: 20 },
          { header: "Создано", key: "createdBy", width: 20 },
          { header: "Обновлено", key: "updatedBy", width: 20 },
        ]

        families.forEach((family) => {
          worksheet.addRow({
            caseNumber: family.caseNumber,
            familyName: family.familyName,
            address: family.address,
            region: family.region,
            registrationAddress: family.registrationAddress || "",
            district: family.district,
            city: family.city || "",
            status: family.status,
            riskLevel: family.riskLevel === 'high' ? "Высокий" : family.riskLevel === 'medium' ? "Средний" : "Низкий",
            riskFactors: family.riskFactors?.join(", ") || "",
            registrationDate: family.registrationDate?.toLocaleDateString() || "",
            lastUpdate: family.lastUpdate?.toLocaleDateString() || "",
            isActive: family.isActive ? "Да" : "Нет",
            inactiveReason: family.inactiveReason || "",
            notes: family.notes || "",
            children: family.children || "",
            settingReason: family.settingReason || "",
            inspectionStatus: family.inspectionStatus === 'not-inspected' ? 'Не обследована' : family.inspectionStatus === 'inspected' ? 'Обследована' : family.inspectionStatus === 'pending' ? 'В ожидании' : "",
            familyType: family.familyType === 'full' ? 'Полная' : family.familyType === 'single-mother' ? 
            'Одинокая мать (форма 4)' : family.familyType === 'widow' ? 'Вдова' : family.familyType === 'widower' ? 'Вдовец'
            : family.familyType === 'divorced' ? 'В разводе' : family.familyType === 'stepparent' ? 'С отчимом/мачехой'
            : family.familyType === 'with-cohabitant' ? 'С сожителем/сожительницей' : family.familyType === 'with-grandparents'
            ? 'С бабушкой и дедушкой' : family.familyType === 'guardian' ? 'Опекун' : "",
            housingType: family.housingType === 'apartment' ? 'Квартира'
            : family.housingType === 'house' ? 'Частный дом'
            : family.housingType === 'dormitory' ? 'Общежитие'
            : family.housingType === 'rental' ? 'Арендное жилье'
            : family.housingType === 'relatives' ? 'У родственников'
            : family.housingType === 'social' ? 'Социальное жилье'
            : family.housingType === 'other' ? 'Другое'
            : "",
            employment: family.employment === 'employed-official' ? 'Работает официально'
            : family.employment === 'employed-unofficial' ? 'Работает неофициально'
            : family.employment === 'self-employed' ? 'Самозанятый'
            : family.employment === 'unemployed' ? 'Безработный'
            : family.employment === 'part-time' ? 'Частичная занятость' 
            : "",
            workplace: family.workplace || "",
            tzhsReason: family.tzhsReason || "",
            nbReason: family.nbReason || "",
            familyIncome: family.familyIncome || "",
            needsSupport: family.needsSupport ? "Да" : "Нет",
            needsEducation: family.needsEducation ? "Да" : "Нет",
            needsHealth: family.needsHealth ? "Да" : "Нет",
            needsPolice: family.needsPolice ? "Да" : "Нет",
            hasDisability: family.hasDisability ? "Да" : "Нет",
            contactPhone: family.contactPhone || "",
            contactEmail: family.contactEmail || "",
            incomeSource: family.incomeSource || "",
            monthlyIncome: family.monthlyIncome || "",
            socialBenefits: family.socialBenefits?.join(", ") || "",
            referralSource: family.referralSource || "",
            primaryLanguage: family.primaryLanguage || "",
            hasInterpreterNeeded: family.hasInterpreterNeeded ? "Да" : "Нет",
            membersCount: family._count?.members ?? 0,
            supportCount: family._count?.supportMeasures ?? 0,
            createdBy: family.createdBy?.fullName || "",
            updatedBy: family.updatedBy?.fullName || "",
          })
        })

        worksheet.getRow(1).font = { bold: true }
        worksheet.getRow(1).fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: "FFD3D3D3" },
        }

        const reportsDir = path.join(__dirname, "../reports")
        if (!fs.existsSync(reportsDir)) {
          fs.mkdirSync(reportsDir, { recursive: true })
        }

        const filepath = path.join(reportsDir, `${filename}.xlsx`)
        await workbook.xlsx.writeFile(filepath)

        res.download(filepath, `${filename}.xlsx`, (err) => {
          if (err) throw err
          fs.unlinkSync(filepath)
        })
        break

      case "csv":
        const fields = [
          { label: "Номер дела", value: "caseNumber" },
          { label: "Название семьи", value: "familyName" },
          { label: "Адрес проживания", value: "address" },
          { label: "Адрес прописки", value: "registrationAddress" },
          { label: "Регион", value: "region" },
          { label: "Район", value: "district" },
          { label: "Город", value: "city" },
          { label: "Статус", value: "status" },
          { label: "Уровень риска", value: "riskLevel" },
          { label: "Факторы риска", value: (row) => row.riskFactors?.join(", ") || "" },
          { label: "Дата регистрации", value: (row) => row.registrationDate?.toLocaleDateString() || "" },
          { label: "Последнее обновление", value: (row) => row.lastUpdate?.toLocaleDateString() || "" },
          { label: "Активно", value: (row) => (row.isActive ? "Да" : "Нет") },
          { label: "Причина неактивности", value: "inactiveReason" },
          { label: "Примечания", value: "notes" },
          { label: "Дети", value: "children" },
          { label: "Причина установки", value: "settingReason" },
          { label: "Статус проверки", value: "inspectionStatus" },
          { label: "Тип семьи", value: "familyType" },
          { label: "Тип жилья", value: "housingType" },
          { label: "Занятость", value: "employment" },
          { label: "Место работы", value: "workplace" },
          { label: "Причина ТЖС", value: "tzhsReason" },
          { label: "Причина НБ", value: "nbReason" },
          { label: "Доход семьи", value: "familyIncome" },
          { label: "Нуждается в поддержке", value: (row) => (row.needsSupport ? "Да" : "Нет") },
          { label: "Нуждается в образовании", value: (row) => (row.needsEducation ? "Да" : "Нет") },
          { label: "Нуждается в медицинской помощи", value: (row) => (row.needsHealth ? "Да" : "Нет") },
          { label: "Нуждается в полиции", value: (row) => (row.needsPolice ? "Да" : "Нет") },
          { label: "Имеет инвалидность", value: (row) => (row.hasDisability ? "Да" : "Нет") },
          { label: "Контактный телефон", value: "contactPhone" },
          { label: "Контактный email", value: "contactEmail" },
          { label: "Источник дохода", value: "incomeSource" },
          { label: "Ежемесячный доход", value: "monthlyIncome" },
          { label: "Социальные льготы", value: (row) => row.socialBenefits?.join(", ") || "" },
          { label: "Источник направления", value: "referralSource" },
          { label: "Основной язык", value: "primaryLanguage" },
          { label: "Требуется переводчик", value: (row) => (row.hasInterpreterNeeded ? "Да" : "Нет") },
          { label: "Количество членов", value: (row) => row._count?.members ?? 0 },
          { label: "Количество мер поддержки", value: (row) => row._count?.supportMeasures ?? 0 },
          { label: "Создано", value: (row) => row.createdBy?.fullName || "" },
          { label: "Обновлено", value: (row) => row.updatedBy?.fullName || "" },
        ]

        const csv = new Parser({ fields }).parse(families)
        res.header("Content-Type", "text/csv")
        res.attachment(`${filename}.csv`)
        res.send(csv)
        break

      case "json":
        res.header("Content-Type", "application/json")
        res.attachment(`${filename}.json`)
        res.send(JSON.stringify(families, null, 2))
        break

      case "pdf":
        const doc = new PDFDocument()
        res.header("Content-Type", "application/pdf")
        res.attachment(`${filename}.pdf`)

        doc.pipe(res)
        doc.fontSize(12).text("Families Report", { align: "center" })
        doc.moveDown()

        families.forEach((family, index) => {
          doc.text(`Family ${index + 1}`)
          doc.text(`Case Number: ${family.caseNumber}`)
          doc.text(`Name: ${family.familyName}`)
          doc.text(`Address: ${family.address}`)
          doc.text(`Region: ${family.region}`)
          doc.text(`City: ${family.city || ""}`)
          doc.text(`District: ${family.district}`)
          doc.text(`Members Count: ${family._count?.members ?? 0}`)
          doc.moveDown()
        })

        doc.end()
        break

      default:
        throw new Error("Unsupported format")
    }

    await prisma.reportHistory.create({
      data: {
        filename: `${filename}.${format}`,
        type: "families",
        createdById: req.user.id,
      },
    })
  } catch (error) {
    console.error("Error in generateFamiliesReport:", error)
    res.status(500).json({ message: "Server error", error: error.message })
  }
}

const generateFamilyMembersReport = async (req, res) => {
  try {
    const { format = "excel", region, city, district, startDate, endDate, relationship, gender, ageFrom, ageTo } = req.query

    let familyFilter = {}
    if (req.familyFilter) {
      const accessibleFamilies = await prisma.family.findMany({
        where: req.familyFilter,
        select: { id: true },
      })
      const familyIds = accessibleFamilies.map((family) => family.id)
      familyFilter = { familyId: { in: familyIds } }
    }

    if (region && region !== "all") {
      const regionFamilies = await prisma.family.findMany({
        where: { region },
        select: { id: true },
      })
      const regionFamilyIds = regionFamilies.map((f) => f.id)
      familyFilter.familyId = familyFilter.familyId
        ? { in: regionFamilyIds.filter((id) => familyFilter.familyId.in.includes(id)) }
        : { in: regionFamilyIds }

      if (city) {
        const cityFamilies = await prisma.family.findMany({
          where: { region, city },
          select: { id: true },
        })
        const cityFamilyIds = cityFamilies.map((f) => f.id)
        familyFilter.familyId = familyFilter.familyId
          ? { in: cityFamilyIds.filter((id) => familyFilter.familyId.in.includes(id)) }
          : { in: cityFamilyIds }
      } else if (district) {
        const districtFamilies = await prisma.family.findMany({
          where: { region, district },
          select: { id: true },
        })
        const districtFamilyIds = districtFamilies.map((f) => f.id)
        familyFilter.familyId = familyFilter.familyId
          ? { in: districtFamilyIds.filter((id) => familyFilter.familyId.in.includes(id)) }
          : { in: districtFamilyIds }
      }
    } else if (city || district) {
      return res.status(400).json({ message: "City or district cannot be specified without a region" })
    }

    const ageFilter = {}
    if (ageFrom || ageTo) {
      const now = new Date()
      if (ageFrom) {
        const fromDate = new Date()
        fromDate.setFullYear(now.getFullYear() - Number.parseInt(ageFrom))
        ageFilter.lte = fromDate
      }
      if (ageTo) {
        const toDate = new Date()
        toDate.setFullYear(now.getFullYear() - Number.parseInt(ageTo))
        ageFilter.gte = toDate
      }
    }

    const combinedFilter = {
      ...familyFilter,
      ...(relationship ? { relationship } : {}),
      ...(gender ? { gender } : {}),
      ...(Object.keys(ageFilter).length > 0 ? { birthDate: ageFilter } : {}),
    }

    const familyMembers = await prisma.familyMember.findMany({
      where: combinedFilter,
      include: {
        family: {
          select: {
            caseNumber: true,
            familyName: true,
            region: true,
            district: true,
            city: true,
          },
        },
      },
      orderBy: [{ familyId: "asc" }, { lastName: "asc" }, { firstName: "asc" }],
    })

    const timestamp = new Date().toISOString().replace(/[:.]/g, "-")
    const filename = `family-members-report-${timestamp}`

    const calculateAge = (birthDate) => {
      if (!birthDate) return ""
      const today = new Date()
      const birth = new Date(birthDate)
      let age = today.getFullYear() - birth.getFullYear()
      const monthDiff = today.getMonth() - birth.getMonth()
      if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birth.getDate())) {
        age--
      }
      return age
    }

    switch (format.toLowerCase()) {
      case "excel":
        const workbook = new ExcelJS.Workbook()
        const worksheet = workbook.addWorksheet("Family Members Report")

        worksheet.columns = [
          { header: "Номер дела семьи", key: "caseNumber", width: 20 },
          { header: "Название семьи", key: "familyName", width: 20 },
          { header: "Регион", key: "region", width: 15 },
          { header: "Район", key: "district", width: 15 },
          { header: "Город", key: "city", width: 15 },
          { header: "Имя", key: "firstName", width: 15 },
          { header: "Фамилия", key: "lastName", width: 15 },
          { header: "Отчество", key: "middleName", width: 15 },
          { header: "Дата рождения", key: "birthDate", width: 15 },
          { header: "Возраст", key: "age", width: 10 },
          { header: "Пол", key: "gender", width: 10 },
          { header: "Родственная связь", key: "relationship", width: 15 },
          { header: "Тип документа", key: "documentType", width: 15 },
          { header: "Номер документа", key: "documentNumber", width: 20 },
          { header: "Дата выдачи документа", key: "documentIssueDate", width: 15 },
          { header: "Дата истечения документа", key: "documentExpiryDate", width: 15 },
          { header: "Адрес прописки", key: "registrationAddress", width: 30 },
          { header: "Образование", key: "education", width: 15 },
          { header: "Класс", key: "grade", width: 10 },
          { header: "Учреждение", key: "institution", width: 20 },
          { header: "Курс", key: "course", width: 15 },
          { header: "Финансирование", key: "funding", width: 15 },
          { header: "Питание", key: "meals", width: 15 },
          { header: "Примечания", key: "notes", width: 30 },
          { header: "Статус", key: "status", width: 15 },
          { header: "Активно", key: "isActive", width: 10 },
          { header: "Гражданство", key: "citizenship", width: 15 },
          { header: "Этническая принадлежность", key: "ethnicity", width: 15 },
          { header: "Семейное положение", key: "maritalStatus", width: 15 },
          { header: "Номер телефона", key: "phoneNumber", width: 15 },
          { header: "Email", key: "email", width: 20 },
          { header: "Занятость", key: "employment", width: 15 },
          { header: "Состояние здоровья", key: "healthStatus", width: 15 },
          { header: "Инвалидность", key: "disabilities", width: 20 },
          { header: "Особые потребности", key: "specialNeeds", width: 15 },
          { header: "Глава семьи", key: "isHeadOfHousehold", width: 15 },
          { header: "Основной опекун", key: "primaryCaregiver", width: 15 },
          { header: "Сумма дохода", key: "incomeAmount", width: 15 },
          { header: "Источник дохода", key: "incomeSource", width: 20 },
          { header: "Медицинская страховка", key: "medicalInsurance", width: 15 },
          { header: "Хронические заболевания", key: "chronicConditions", width: 30 },
          { header: "Аллергии", key: "allergies", width: 30 },
          { header: "Медикаменты", key: "medications", width: 30 },
        ]

        familyMembers.forEach((member) => {
          worksheet.addRow({
            caseNumber: member.family.caseNumber,
            familyName: member.family.familyName,
            region: member.family.region,
            district: member.family.district,
            city: member.family.city || "",
            firstName: member.firstName,
            lastName: member.lastName,
            middleName: member.middleName || "",
            birthDate: member.birthDate ? member.birthDate.toLocaleDateString() : "",
            age: calculateAge(member.birthDate),
            gender: member.gender || "",
            relationship: member.relationship,
            documentType: member.documentType || "",
            documentNumber: member.documentNumber || "",
            documentIssueDate: member.documentIssueDate ? member.documentIssueDate.toLocaleDateString() : "",
            documentExpiryDate: member.documentExpiryDate ? member.documentExpiryDate.toLocaleDateString() : "",
            registrationAddress: member.registrationAddress || "",
            education: member.education || "",
            grade: member.grade || "",
            institution: member.institution || "",
            course: member.course || "",
            funding: member.funding || "",
            meals: member.meals || "",
            notes: member.notes || "",
            status: member.status || "",
            isActive: member.isActive ? "Да" : "Нет",
            citizenship: member.citizenship || "",
            ethnicity: member.ethnicity || "",
            maritalStatus: member.maritalStatus || "",
            phoneNumber: member.phoneNumber || "",
            email: member.email || "",
            employment: member.employment || "",
            healthStatus: member.healthStatus || "",
            disabilities: member.disabilities || "",
            specialNeeds: member.specialNeeds ? "Да" : "Нет",
            isHeadOfHousehold: member.isHeadOfHousehold ? "Да" : "Нет",
            primaryCaregiver: member.primaryCaregiver ? "Да" : "Нет",
            incomeAmount: member.incomeAmount || "",
            incomeSource: member.incomeSource || "",
            medicalInsurance: member.medicalInsurance || "",
            chronicConditions: member.chronicConditions.join(", "),
            allergies: member.allergies.join(", "),
            medications: member.medications.join(", "),
          })
        })

        worksheet.getRow(1).font = { bold: true }
        worksheet.getRow(1).fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: "FFD3D3D3" },
        }

        const reportsDir = path.join(__dirname, "../reports")
        if (!fs.existsSync(reportsDir)) {
          fs.mkdirSync(reportsDir, { recursive: true })
        }

        const filepath = path.join(reportsDir, `${filename}.xlsx`)
        await workbook.xlsx.writeFile(filepath)

        res.download(filepath, `${filename}.xlsx`, (err) => {
          if (err) throw err
          fs.unlinkSync(filepath)
        })
        break

      case "csv":
        const fields = [
          { label: "Номер дела семьи", value: (row) => row.family.caseNumber },
          { label: "Название семьи", value: (row) => row.family.familyName },
          { label: "Регион", value: (row) => row.family.region },
          { label: "Район", value: (row) => row.family.district },
          { label: "Город", value: (row) => row.family.city || "" },
          { label: "Имя", value: "firstName" },
          { label: "Фамилия", value: "lastName" },
          { label: "Отчество", value: "middleName" },
          { label: "Дата рождения", value: (row) => (row.birthDate ? row.birthDate.toLocaleDateString() : "") },
          { label: "Возраст", value: (row) => calculateAge(row.birthDate) },
          { label: "Пол", value: "gender" },
          { label: "Родственная связь", value: "relationship" },
          { label: "Тип документа", value: "documentType" },
          { label: "Номер документа", value: "documentNumber" },
          {
            label: "Дата выдачи документа",
            value: (row) => (row.documentIssueDate ? row.documentIssueDate.toLocaleDateString() : ""),
          },
          {
            label: "Дата истечения документа",
            value: (row) => (row.documentExpiryDate ? row.documentExpiryDate.toLocaleDateString() : ""),
          },
          { label: "Адрес прописки", value: "registrationAddress" },
          { label: "Образование", value: "education" },
          { label: "Класс", value: "grade" },
          { label: "Учреждение", value: "institution" },
          { label: "Курс", value: "course" },
          { label: "Финансирование", value: "funding" },
          { label: "Питание", value: "meals" },
          { label: "Примечания", value: "notes" },
          { label: "Статус", value: "status" },
          { label: "Активно", value: (row) => (row.isActive ? "Да" : "Нет") },
          { label: "Гражданство", value: "citizenship" },
          { label: "Этническая принадлежность", value: "ethnicity" },
          { label: "Семейное положение", value: "maritalStatus" },
          { label: "Номер телефона", value: "phoneNumber" },
          { label: "Email", value: "email" },
          { label: "Занятость", value: "employment" },
          { label: "Состояние здоровья", value: "healthStatus" },
          { label: "Инвалидность", value: "disabilities" },
          { label: "Особые потребности", value: (row) => (row.specialNeeds ? "Да" : "Нет") },
          { label: "Глава семьи", value: (row) => (row.isHeadOfHousehold ? "Да" : "Нет") },
          { label: "Основной опекун", value: (row) => (row.primaryCaregiver ? "Да" : "Нет") },
          { label: "Сумма дохода", value: "incomeAmount" },
          { label: "Источник дохода", value: "incomeSource" },
          { label: "Медицинская страховка", value: "medicalInsurance" },
          { label: "Хронические заболевания", value: (row) => row.chronicConditions.join(", ") },
          { label: "Аллергии", value: (row) => row.allergies.join(", ") },
          { label: "Медикаменты", value: (row) => row.medications.join(", ") },
        ]

        const csv = new Parser({ fields }).parse(familyMembers)
        res.header("Content-Type", "text/csv")
        res.attachment(`${filename}.csv`)
        res.send(csv)
        break

      case "json":
        res.header("Content-Type", "application/json")
        res.attachment(`${filename}.json`)
        res.send(JSON.stringify(familyMembers, null, 2))
        break

      case "pdf":
        const doc = new PDFDocument()
        res.header("Content-Type", "application/pdf")
        res.attachment(`${filename}.pdf`)

        doc.pipe(res)
        doc.fontSize(12).text("Family Members Report", { align: "center" })
        doc.moveDown()

        familyMembers.forEach((member, index) => {
          doc.text(`Member ${index + 1}`)
          doc.text(`Family: ${member.family.familyName} (${member.family.caseNumber})`)
          doc.text(`Region: ${member.family.region}`)
          doc.text(`City: ${member.family.city || ""}`)
          doc.text(`District: ${member.family.district}`)
          doc.text(`Name: ${member.lastName} ${member.firstName} ${member.middleName || ""}`)
          doc.text(`Relationship: ${member.relationship}`)
          doc.moveDown()
        })

        doc.end()
        break

      default:
        throw new Error("Unsupported format")
    }

    await prisma.reportHistory.create({
      data: {
        filename: `${filename}.${format}`,
        type: "members",
        createdById: req.user.id,
      },
    })
  } catch (error) {
    console.error("Error in generateFamilyMembersReport:", error)
    res.status(500).json({ message: "Server error", error: error.message })
  }
}

const generateSupportReport = async (req, res) => {
  try {
    const { format = "excel", region, city, district, startDate, endDate, type, status } = req.query

    let familyFilter = {}
    if (req.familyFilter) {
      const accessibleFamilies = await prisma.family.findMany({
        where: req.familyFilter,
        select: { id: true },
      })
      const familyIds = accessibleFamilies.map((family) => family.id)
      familyFilter = { familyId: { in: familyIds } }
    }

    if (region && region !== "all") {
      const regionFamilies = await prisma.family.findMany({
        where: { region },
        select: { id: true },
      })
      const regionFamilyIds = regionFamilies.map((f) => f.id)
      familyFilter.familyId = familyFilter.familyId
        ? { in: regionFamilyIds.filter((id) => familyFilter.familyId.in.includes(id)) }
        : { in: regionFamilyIds }

      if (city) {
        const cityFamilies = await prisma.family.findMany({
          where: { region, city },
          select: { id: true },
        })
        const cityFamilyIds = cityFamilies.map((f) => f.id)
        familyFilter.familyId = familyFilter.familyId
          ? { in: cityFamilyIds.filter((id) => familyFilter.familyId.in.includes(id)) }
          : { in: cityFamilyIds }
      } else if (district) {
        const districtFamilies = await prisma.family.findMany({
          where: { region, district },
          select: { id: true },
        })
        const districtFamilyIds = districtFamilies.map((f) => f.id)
        familyFilter.familyId = familyFilter.familyId
          ? { in: districtFamilyIds.filter((id) => familyFilter.familyId.in.includes(id)) }
          : { in: districtFamilyIds }
      }
    } else if (city || district) {
      return res.status(400).json({ message: "City or district cannot be specified without a region" })
    }

    let dateFilter = {}
    if (startDate || endDate) {
      dateFilter = {
        startDate: {},
      }
      if (startDate) dateFilter.startDate.gte = new Date(startDate)
      if (endDate) dateFilter.startDate.lte = new Date(endDate)
    }

    const combinedFilter = {
      ...familyFilter,
      ...(type ? { type } : {}),
      ...(status ? { status } : {}),
      ...dateFilter,
    }

    const supportMeasures = await prisma.supportMeasure.findMany({
      where: combinedFilter,
      include: {
        family: {
          select: {
            caseNumber: true,
            familyName: true,
            region: true,
            district: true,
            city: true,
          },
        },
        member: {
          select: {
            firstName: true,
            lastName: true,
            middleName: true,
          },
        },
        createdBy: {
          select: {
            fullName: true,
          },
        },
      },
      orderBy: { startDate: "desc" },
    })

    const timestamp = new Date().toISOString().replace(/[:.]/g, "-")
    const filename = `support-measures-report-${timestamp}`

    switch (format.toLowerCase()) {
      case "excel":
        const workbook = new ExcelJS.Workbook()
        const worksheet = workbook.addWorksheet("Support Measures Report")

        worksheet.columns = [
          { header: "Номер дела семьи", key: "caseNumber", width: 20 },
          { header: "Название семьи", key: "familyName", width: 20 },
          { header: "Регион", key: "region", width: 15 },
          { header: "Район", key: "district", width: 15 },
          { header: "Город", key: "city", width: 15 },
          { header: "Член семьи", key: "member", width: 25 },
          { header: "Тип", key: "type", width: 15 },
          { header: "Описание", key: "description", width: 30 },
          { header: "Категория", key: "category", width: 15 },
          { header: "Дата начала", key: "startDate", width: 15 },
          { header: "Дата окончания", key: "endDate", width: 15 },
          { header: "Статус", key: "status", width: 15 },
          { header: "Поставщик", key: "provider", width: 20 },
          { header: "Результат", key: "result", width: 30 },
          { header: "Примечания", key: "notes", width: 30 },
          { header: "Создано", key: "createdBy", width: 20 },
          { header: "Дата создания", key: "createdAt", width: 15 },
          { header: "Приоритет", key: "priority", width: 15 },
          { header: "Стоимость", key: "cost", width: 15 },
          { header: "Источник финансирования", key: "fundingSource", width: 20 },
          { header: "Контактное лицо", key: "contactPerson", width: 20 },
          { header: "Контактный телефон", key: "contactPhone", width: 15 },
          { header: "Контактный email", key: "contactEmail", width: 20 },
          { header: "Частота", key: "frequency", width: 15 },
          { header: "Местоположение", key: "location", width: 20 },
          { header: "Дата последующего контроля", key: "followUpDate", width: 15 },
          { header: "Дата оценки", key: "evaluationDate", width: 15 },
          { header: "Эффективность", key: "effectiveness", width: 15 },
        ]

        supportMeasures.forEach((support) => {
          const memberName = support.member
            ? `${support.member.lastName} ${support.member.firstName} ${support.member.middleName || ""}`.trim()
            : "Entire family"

          worksheet.addRow({
            caseNumber: support.family.caseNumber,
            familyName: support.family.familyName,
            region: support.family.region,
            district: support.family.district,
            city: support.family.city || "",
            member: memberName,
            type: support.type,
            description: support.description,
            category: support.category || "",
            startDate: support.startDate.toLocaleDateString(),
            endDate: support.endDate ? support.endDate.toLocaleDateString() : "",
            status: support.status,
            provider: support.provider || "",
            result: support.result || "",
            notes: support.notes || "",
            createdBy: support.createdBy.fullName,
            createdAt: new Date(support.createdAt).toLocaleDateString(),
            priority: support.priority || "",
            cost: support.cost || "",
            fundingSource: support.fundingSource || "",
            contactPerson: support.contactPerson || "",
            contactPhone: support.contactPhone || "",
            contactEmail: support.contactEmail || "",
            frequency: support.frequency || "",
            location: support.location || "",
            followUpDate: support.followUpDate ? support.followUpDate.toLocaleDateString() : "",
            evaluationDate: support.evaluationDate ? support.evaluationDate.toLocaleDateString() : "",
            effectiveness: support.effectiveness || "",
          })
        })

        worksheet.getRow(1).font = { bold: true }
        worksheet.getRow(1).fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: "FFD3D3D3" },
        }

        const reportsDir = path.join(__dirname, "../reports")
        if (!fs.existsSync(reportsDir)) {
          fs.mkdirSync(reportsDir, { recursive: true })
        }

        const filepath = path.join(reportsDir, `${filename}.xlsx`)
        await workbook.xlsx.writeFile(filepath)

        res.download(filepath, `${filename}.xlsx`, (err) => {
          if (err) throw err
          fs.unlinkSync(filepath)
        })
        break

      case "csv":
        const fields = [
          { label: "Номер дела семьи", value: (row) => row.family.caseNumber },
          { label: "Название семьи", value: (row) => row.family.familyName },
          { label: "Регион", value: (row) => row.family.region },
          { label: "Район", value: (row) => row.family.district },
          { label: "Город", value: (row) => row.family.city || "" },
          {
            label: "Член семьи",
            value: (row) =>
              row.member
                ? `${row.member.lastName} ${row.member.firstName} ${row.member.middleName || ""}`.trim()
                : "Entire family",
          },
          { label: "Тип", value: "type" },
          { label: "Описание", value: "description" },
          { label: "Категория", value: "category" },
          { label: "Дата начала", value: (row) => row.startDate.toLocaleDateString() },
          { label: "Дата окончания", value: (row) => (row.endDate ? row.endDate.toLocaleDateString() : "") },
          { label: "Статус", value: "status" },
          { label: "Поставщик", value: "provider" },
          { label: "Результат", value: "result" },
          { label: "Примечания", value: "notes" },
          { label: "Создано", value: (row) => row.createdBy.fullName },
          { label: "Дата создания", value: (row) => new Date(row.createdAt).toLocaleDateString() },
          { label: "Приоритет", value: "priority" },
          { label: "Стоимость", value: "cost" },
          { label: "Источник финансирования", value: "fundingSource" },
          { label: "Контактное лицо", value: "contactPerson" },
          { label: "Контактный телефон", value: "contactPhone" },
          { label: "Контактный email", value: "contactEmail" },
          { label: "Частота", value: "frequency" },
          { label: "Местоположение", value: "location" },
          { label: "Дата последующего контроля", value: (row) => (row.followUpDate ? row.followUpDate.toLocaleDateString() : "") },
          {
            label: "Дата оценки",
            value: (row) => (row.evaluationDate ? row.evaluationDate.toLocaleDateString() : ""),
          },
          { label: "Эффективность", value: "effectiveness" },
        ]

        const csv = new Parser({ fields }).parse(supportMeasures)
        res.header("Content-Type", "text/csv")
        res.attachment(`${filename}.csv`)
        res.send(csv)
        break

      case "json":
        res.header("Content-Type", "application/json")
        res.attachment(`${filename}.json`)
        res.send(JSON.stringify(supportMeasures, null, 2))
        break

      case "pdf":
        const doc = new PDFDocument()
        res.header("Content-Type", "application/pdf")
        res.attachment(`${filename}.pdf`)

        doc.pipe(res)
        doc.fontSize(12).text("Support Measures Report", { align: "center" })
        doc.moveDown()

        supportMeasures.forEach((support, index) => {
          const memberName = support.member
            ? `${support.member.lastName} ${support.member.firstName} ${support.member.middleName || ""}`.trim()
            : "Entire family"
          doc.text(`Support Measure ${index + 1}`)
          doc.text(`Family: ${support.family.familyName} (${support.family.caseNumber})`)
          doc.text(`Region: ${support.family.region}`)
          doc.text(`City: ${support.family.city || ""}`)
          doc.text(`District: ${support.family.district}`)
          doc.text(`Member: ${memberName}`)
          doc.text(`Type: ${support.type}`)
          doc.text(`Description: ${support.description}`)
          doc.moveDown()
        })

        doc.end()
        break

      default:
        throw new Error("Unsupported format")
    }

    await prisma.reportHistory.create({
      data: {
        filename: `${filename}.${format}`,
        type: "support",
        createdById: req.user.id,
      },
    })
  } catch (error) {
    console.error("Error in generateSupportReport:", error)
    res.status(500).json({ message: "Server error", error: error.message })
  }
}

const generateAnalyticsReport = async (req, res) => {
  try {
    const { format = "excel", region, city, district, startDate, endDate } = req.query
    const filter = req.familyFilter || {}

    if (region && region !== "all") {
      filter.region = region
      if (city) {
        filter.city = city
        delete filter.district
      } else if (district) {
        filter.district = district
        delete filter.city
      }
    } else if (city || district) {
      return res.status(400).json({ message: "City or district cannot be specified without a region" })
    }

    if (startDate || endDate) {
      filter.registrationDate = {}
      if (startDate) filter.registrationDate.gte = new Date(startDate)
      if (endDate) filter.registrationDate.lte = new Date(endDate)
    }

    let familyFilter = {}
    if (req.familyFilter) {
      const accessibleFamilies = await prisma.family.findMany({
        where: req.familyFilter,
        select: { id: true },
      })
      const familyIds = accessibleFamilies.map((family) => family.id)
      familyFilter = { familyId: { in: familyIds } }
    }

    if (region && region !== "all") {
      const regionFamilies = await prisma.family.findMany({
        where: { region },
        select: { id: true },
      })
      const regionFamilyIds = regionFamilies.map((f) => f.id)
      familyFilter.familyId = familyFilter.familyId
        ? { in: regionFamilyIds.filter((id) => familyFilter.familyId.in.includes(id)) }
        : { in: regionFamilyIds }

      if (city) {
        const cityFamilies = await prisma.family.findMany({
          where: { region, city },
          select: { id: true },
        })
        const cityFamilyIds = cityFamilies.map((f) => f.id)
        familyFilter.familyId = familyFilter.familyId
          ? { in: cityFamilyIds.filter((id) => familyFilter.familyId.in.includes(id)) }
          : { in: cityFamilyIds }
      } else if (district) {
        const districtFamilies = await prisma.family.findMany({
          where: { region, district },
          select: { id: true },
        })
        const districtFamilyIds = districtFamilies.map((f) => f.id)
        familyFilter.familyId = familyFilter.familyId
          ? { in: districtFamilyIds.filter((id) => familyFilter.familyId.in.includes(id)) }
          : { in: districtFamilyIds }
      }
    } else if (city || district) {
      return res.status(400).json({ message: "City or district cannot be specified without a region" })
    }

    const totalFamilies = await prisma.family.count({ where: filter })
    const familiesByRegion = await prisma.family.groupBy({
      by: ["region"],
      where: filter,
      _count: true,
    })
    const familiesByDistrict = await prisma.family.groupBy({
      by: ["district"],
      where: filter,
      _count: true,
    })
    const familiesByCity = await prisma.family.groupBy({
      by: ["city"],
      where: filter,
      _count: true,
    })
    const familiesByRiskLevel = await prisma.family.groupBy({
      by: ["riskLevel"],
      where: filter,
      _count: true,
    })
    const familiesByStatus = await prisma.family.groupBy({
      by: ["status"],
      where: filter,
      _count: true,
    })
    const familiesByFamilyType = await prisma.family.groupBy({
      by: ["familyType"],
      where: filter,
      _count: true,
    })
    const familiesByHousingType = await prisma.family.groupBy({
      by: ["housingType"],
      where: filter,
      _count: true,
    })

    const totalFamilyMembers = await prisma.familyMember.count({ where: familyFilter })
    const membersByGender = await prisma.familyMember.groupBy({
      by: ["gender"],
      where: familyFilter,
      _count: true,
    })
    const membersByRelationship = await prisma.familyMember.groupBy({
      by: ["relationship"],
      where: familyFilter,
      _count: true,
    })
    const membersByEducation = await prisma.familyMember.groupBy({
      by: ["education"],
      where: familyFilter,
      _count: true,
    })

    const totalSupportMeasures = await prisma.supportMeasure.count({ where: familyFilter })
    const supportMeasuresByType = await prisma.supportMeasure.groupBy({
      by: ["type"],
      where: familyFilter,
      _count: true,
    })
    const supportMeasuresByStatus = await prisma.supportMeasure.groupBy({
      by: ["status"],
      where: familyFilter,
      _count: true,
    })
    const supportMeasuresByCategory = await prisma.supportMeasure.groupBy({
      by: ["category"],
      where: familyFilter,
      _count: true,
    })

    const timestamp = new Date().toISOString().replace(/[:.]/g, "-")
    const filename = `analytics-report-${timestamp}`

    switch (format.toLowerCase()) {
      case "excel":
        const workbook = new ExcelJS.Workbook()

        const regionWorksheet = workbook.addWorksheet("Families by Region")
        regionWorksheet.columns = [
          { header: "Регион", key: "region", width: 20 },
          { header: "Количество", key: "count", width: 10 },
          { header: "Процент", key: "percentage", width: 15 },
        ]
        familiesByRegion.forEach((item) => {
          regionWorksheet.addRow({
            region: item.region,
            count: item._count,
            percentage: ((item._count / totalFamilies) * 100).toFixed(2) + "%",
          })
        })

        const cityWorksheet = workbook.addWorksheet("Families by City")
        cityWorksheet.columns = [
          { header: "Город", key: "city", width: 20 },
          { header: "Количество", key: "count", width: 10 },
          { header: "Процент", key: "percentage", width: 15 },
        ]
        familiesByCity.forEach((item) => {
          cityWorksheet.addRow({
            city: item.city || "Not Specified",
            count: item._count,
            percentage: ((item._count / totalFamilies) * 100).toFixed(2) + "%",
          })
        })

        const supportTypeWorksheet = workbook.addWorksheet("Support Measures by Type")
        supportTypeWorksheet.columns = [
          { header: "Тип", key: "type", width: 20 },
          { header: "Количество", key: "count", width: 10 },
          { header: "Процент", key: "percentage", width: 15 },
        ]
        supportMeasuresByType.forEach((item) => {
          supportTypeWorksheet.addRow({
            type: item.type || "Not Specified",
            count: item._count,
            percentage: ((item._count / totalSupportMeasures) * 100).toFixed(2) + "%",
          })
        })

        const supportStatusWorksheet = workbook.addWorksheet("Support Measures by Status")
        supportStatusWorksheet.columns = [
          { header: "Статус", key: "status", width: 20 },
          { header: "Количество", key: "count", width: 10 },
          { header: "Процент", key: "percentage", width: 15 },
        ]
        supportMeasuresByStatus.forEach((item) => {
          supportStatusWorksheet.addRow({
            status: item.status || "Not Specified",
            count: item._count,
            percentage: ((item._count / totalSupportMeasures) * 100).toFixed(2) + "%",
          })
        })

        const supportCategoryWorksheet = workbook.addWorksheet("Support Measures by Category")
        supportCategoryWorksheet.columns = [
          { header: "Категория", key: "category", width: 20 },
          { header: "Количество", key: "count", width: 10 },
          { header: "Процент", key: "percentage", width: 15 },
        ]
        supportMeasuresByCategory.forEach((item) => {
          supportCategoryWorksheet.addRow({
            category: item.category || "Not Specified",
            count: item._count,
            percentage: ((item._count / totalSupportMeasures) * 100).toFixed(2) + "%",
          })
        })

        const summaryWorksheet = workbook.addWorksheet("Summary")
        summaryWorksheet.columns = [
          { header: "Метрика", key: "metric", width: 30 },
          { header: "Значение", key: "value", width: 20 },
        ]
        summaryWorksheet.addRows([
          { metric: "Total Families", value: totalFamilies },
          { metric: "Total Family Members", value: totalFamilyMembers },
          { metric: "Total Support Measures", value: totalSupportMeasures },
          {
            metric: "Average Members per Family",
            value: totalFamilies ? (totalFamilyMembers / totalFamilies).toFixed(2) : 0,
          },
          {
            metric: "Average Support Measures per Family",
            value: totalFamilies ? (totalSupportMeasures / totalFamilies).toFixed(2) : 0,
          },
        ])

        workbook.worksheets.forEach((sheet) => {
          sheet.getRow(1).font = { bold: true }
          sheet.getRow(1).fill = {
            type: "pattern",
            pattern: "solid",
            fgColor: { argb: "FFD3D3D3" },
          }
        })

        const reportsDir = path.join(__dirname, "../reports")
        if (!fs.existsSync(reportsDir)) {
          fs.mkdirSync(reportsDir, { recursive: true })
        }

        const filepath = path.join(reportsDir, `${filename}.xlsx`)
        await workbook.xlsx.writeFile(filepath)

        res.download(filepath, `${filename}.xlsx`, (err) => {
          if (err) throw err
          fs.unlinkSync(filepath)
        })
        break

      case "csv":
        const summaryData = [
          { metric: "Total Families", value: totalFamilies },
          { metric: "Total Family Members", value: totalFamilyMembers },
          { metric: "Total Support Measures", value: totalSupportMeasures },
          {
            metric: "Average Members per Family",
            value: totalFamilies ? (totalFamilyMembers / totalFamilies).toFixed(2) : 0,
          },
          {
            metric: "Average Support Measures per Family",
            value: totalFamilies ? (totalSupportMeasures / totalFamilies).toFixed(2) : 0,
          },
        ]
        const fields = [
          { label: "Метрика", value: "metric" },
          { label: "Значение", value: "value" },
        ]
        const csv = new Parser({ fields }).parse(summaryData)
        res.header("Content-Type", "text/csv")
        res.attachment(`${filename}.csv`)
        res.send(csv)
        break

      case "json":
        const analyticsData = {
          totalFamilies,
          familiesByRegion,
          familiesByDistrict,
          familiesByCity,
          familiesByRiskLevel,
          familiesByStatus,
          familiesByFamilyType,
          familiesByHousingType,
          totalFamilyMembers,
          membersByGender,
          membersByRelationship,
          membersByEducation,
          totalSupportMeasures,
          supportMeasuresByType,
          supportMeasuresByStatus,
          supportMeasuresByCategory,
          averages: {
            membersPerFamily: totalFamilies ? (totalFamilyMembers / totalFamilies).toFixed(2) : 0,
            supportMeasuresPerFamily: totalFamilies ? (totalSupportMeasures / totalFamilies).toFixed(2) : 0,
          },
        }
        res.header("Content-Type", "application/json")
        res.attachment(`${filename}.json`)
        res.send(JSON.stringify(analyticsData, null, 2))
        break

      case "pdf":
        const doc = new PDFDocument()
        res.header("Content-Type", "application/pdf")
        res.attachment(`${filename}.pdf`)

        doc.pipe(res)
        doc.fontSize(12).text("Analytics Report", { align: "center" })
        doc.moveDown()
        doc.text(`Total Families: ${totalFamilies}`)
        doc.text(`Total Family Members: ${totalFamilyMembers}`)
        doc.text(`Total Support Measures: ${totalSupportMeasures}`)
        doc.text(
          `Average Members per Family: ${
            totalFamilies ? (totalFamilyMembers / totalFamilies).toFixed(2) : 0
          }`,
        )
        doc.text(
          `Average Support Measures per Family: ${
            totalFamilies ? (totalSupportMeasures / totalFamilies).toFixed(2) : 0
          }`,
        )
        doc.moveDown()

        doc.text("Families by Region:")
        familiesByRegion.forEach((item) => {
          doc.text(`${item.region}: ${item._count} (${((item._count / totalFamilies) * 100).toFixed(2)}%)`)
        })
        doc.moveDown()

        doc.text("Families by City:")
        familiesByCity.forEach((item) => {
          doc.text(`${item.city || "Not Specified"}: ${item._count} (${((item._count / totalFamilies) * 100).toFixed(2)}%)`)
        })
        doc.moveDown()

        doc.text("Families by District:")
        familiesByDistrict.forEach((item) => {
          doc.text(`${item.district}: ${item._count} (${((item._count / totalFamilies) * 100).toFixed(2)}%)`)
        })
        doc.moveDown()

        doc.text("Families by Risk Level:")
        familiesByRiskLevel.forEach((item) => {
          doc.text(
            `${item.riskLevel || "Not Specified"}: ${item._count} (${((item._count / totalFamilies) * 100).toFixed(2)}%)`,
          )
        })
        doc.moveDown()

        doc.text("Families by Status:")
        familiesByStatus.forEach((item) => {
          doc.text(
            `${item.status || "Not Specified"}: ${item._count} (${((item._count / totalFamilies) * 100).toFixed(2)}%)`,
          )
        })
        doc.moveDown()

        doc.text("Families by Family Type:")
        familiesByFamilyType.forEach((item) => {
          doc.text(
            `${item.familyType || "Not Specified"}: ${item._count} (${((item._count / totalFamilies) * 100).toFixed(2)}%)`,
          )
        })
        doc.moveDown()

        doc.text("Families by Housing Type:")
        familiesByHousingType.forEach((item) => {
          doc.text(
            `${item.housingType || "Not Specified"}: ${item._count} (${((item._count / totalFamilies) * 100).toFixed(2)}%)`,
          )
        })
        doc.moveDown()

        doc.text("Members by Gender:")
        membersByGender.forEach((item) => {
          doc.text(
            `${item.gender || "Not Specified"}: ${item._count} (${((item._count / totalFamilyMembers) * 100).toFixed(2)}%)`,
          )
        })
        doc.moveDown()

        doc.text("Members by Relationship:")
        membersByRelationship.forEach((item) => {
          doc.text(
            `${item.relationship || "Not Specified"}: ${item._count} (${((item._count / totalFamilyMembers) * 100).toFixed(2)}%)`,
          )
        })
        doc.moveDown()

        doc.text("Members by Education:")
        membersByEducation.forEach((item) => {
          doc.text(
            `${item.education || "Not Specified"}: ${item._count} (${((item._count / totalFamilyMembers) * 100).toFixed(2)}%)`,
          )
        })
        doc.moveDown()

        doc.text("Support Measures by Type:")
        supportMeasuresByType.forEach((item) => {
          doc.text(
            `${item.type || "Not Specified"}: ${item._count} (${((item._count / totalSupportMeasures) * 100).toFixed(2)}%)`,
          )
        })
        doc.moveDown()

        doc.text("Support Measures by Status:")
        supportMeasuresByStatus.forEach((item) => {
          doc.text(
            `${item.status || "Not Specified"}: ${item._count} (${((item._count / totalSupportMeasures) * 100).toFixed(2)}%)`,
          )
        })
        doc.moveDown()

        doc.text("Support Measures by Category:")
        supportMeasuresByCategory.forEach((item) => {
          doc.text(
            `${item.category || "Not Specified"}: ${item._count} (${((item._count / totalSupportMeasures) * 100).toFixed(2)}%)`,
          )
        })

        doc.end()
        break

      default:
        throw new Error("Unsupported format")
    }

    await prisma.reportHistory.create({
      data: {
        filename: `${filename}.${format}`,
        type: "analytics",
        createdById: req.user.id,
      },
    })
  } catch (error) {
    console.error("Error in generateAnalyticsReport:", error)
    res.status(500).json({ message: "Server error", error: error.message })
  }
}

module.exports = {
  generateFamiliesReport,
  generateFamilyMembersReport,
  generateSupportReport,
  generateAnalyticsReport,
}