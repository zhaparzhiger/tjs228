"use client"

import type React from "react"
import { useState, useEffect } from "react"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { DatePicker } from "@/components/date-picker"
import { FileUp, Download, Eye, Trash2, FileText } from "lucide-react"
import { useToast } from "@/hooks/use-toast"
import axios from "axios"

interface Document {
  id: string
  familyId: string
  title: string
  type: string
  uploadDate: string
  uploadedBy: { fullName: string }
  fileUrl: string
  mimeType?: string
  fileSize?: number
}

interface FamilyDocumentsProps {
  family: { id: string }
  role: "admin" | "school" | "social" | "police" | "health" | "district" | "mobile"
}

export function FamilyDocuments({ family, role }: FamilyDocumentsProps) {
  const { toast } = useToast()
  const [isAddDocumentOpen, setIsAddDocumentOpen] = useState(false)
  const [isViewDocumentOpen, setIsViewDocumentOpen] = useState(false)
  const [selectedDocument, setSelectedDocument] = useState<Document | null>(null)
  const [documents, setDocuments] = useState<Document[]>([])
  const [selectedDate, setSelectedDate] = useState<string>("")

  // === НАСТРОЙКИ ===
  const STATIC_URL = process.env.NEXT_PUBLIC_STATIC_URL || "http://192.168.10.19:5555"

  const typeMap: { [key: string]: string } = {
    act: "Акт",
    certificate: "Справка",
    application: "Заявление",
    document: "Документ",
    other: "Другое",
  }

  // Получаем полный URL для файла
  const getFullUrl = (fileUrl: string): string => {
    if (!fileUrl) return ""
    if (fileUrl.startsWith("http")) return fileUrl

    // Приводим к единому формату /static/...
    let url = fileUrl.startsWith("/static/") 
      ? fileUrl 
      : `/static/${fileUrl.replace(/^\/+/, "")}`

    return `${STATIC_URL}${url}`
  }

  // Fetch documents
  useEffect(() => {
    const fetchDocuments = async () => {
      try {
        const token = localStorage.getItem("auth_token")
        const response = await axios.get(
          `${process.env.NEXT_PUBLIC_API_URL}/documents/family/${family.id}`,
          {
            headers: { Authorization: `Bearer ${token}` },
          }
        )
        setDocuments(response.data)
      } catch (error) {
        console.error("Error fetching documents:", error)
        toast({
          title: "Ошибка",
          description: "Не удалось загрузить документы",
          variant: "destructive",
        })
      }
    }
    fetchDocuments()
  }, [family.id, toast])

  const handleAddDocument = async (e: React.FormEvent) => {
    e.preventDefault()
    const form = e.target as HTMLFormElement
    const formData = new FormData(form)

    formData.append("familyId", family.id)
    if (selectedDate) {
      formData.append("uploadDate", selectedDate)
    }

    const type = formData.get("type") as string
    if (type && typeMap[type]) {
      formData.set("type", typeMap[type])
    }

    try {
      const token = localStorage.getItem("auth_token")
      const response = await axios.post(
        `${process.env.NEXT_PUBLIC_API_URL}/documents/upload`,
        formData,
        {
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "multipart/form-data",
          },
        }
      )

      setDocuments([...documents, response.data.document])
      setIsAddDocumentOpen(false)
      setSelectedDate("")
      
      toast({
        title: "Документ добавлен",
        description: "Новый документ успешно добавлен",
      })
    } catch (error) {
      console.error("Error uploading document:", error)
      toast({
        title: "Ошибка",
        description: "Не удалось добавить документ",
        variant: "destructive",
      })
    }
  }

  const handleDeleteDocument = async (id: string) => {
    try {
      const token = localStorage.getItem("auth_token")
      await axios.delete(`${process.env.NEXT_PUBLIC_API_URL}/documents/${id}`, {
        headers: { Authorization: `Bearer ${token}` },
      })

      setDocuments(documents.filter((doc) => doc.id !== id))
      toast({
        title: "Документ удален",
        description: "Документ успешно удален",
      })
    } catch (error) {
      console.error("Error deleting document:", error)
      toast({
        title: "Ошибка",
        description: "Не удалось удалить документ",
        variant: "destructive",
      })
    }
  }

  const handleViewDocument = (doc: Document) => {
    const fullUrl = getFullUrl(doc.fileUrl)
    console.log("View document:", { original: doc.fileUrl, fullUrl })

    setSelectedDocument({ ...doc, fileUrl: fullUrl })
    setIsViewDocumentOpen(true)
  }

  const handleDownloadDocument = async (doc: Document) => {
    const url = getFullUrl(doc.fileUrl)
    console.log("Download from:", url)

    try {
      const response = await fetch(url)
      if (!response.ok) throw new Error("Failed to fetch file")

      const blob = await response.blob()
      const blobUrl = window.URL.createObjectURL(blob)

      const link = document.createElement("a")
      link.href = blobUrl

      // Определяем расширение
      let ext = ""
      const mime = doc.mimeType?.toLowerCase() || ""
      if (mime.includes("pdf")) ext = ".pdf"
      else if (mime.includes("jpeg") || mime.includes("jpg")) ext = ".jpg"
      else if (mime.includes("png")) ext = ".png"
      else if (mime.includes("word")) ext = ".docx"
      else if (mime.includes("excel") || mime.includes("spreadsheet")) ext = ".xlsx"
      else if (mime.includes("text")) ext = ".txt"

      link.download = `${doc.title}${ext}`
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
      window.URL.revokeObjectURL(blobUrl)

      toast({
        title: "Скачивание начато",
        description: doc.title,
      })
    } catch (error) {
      console.error("Download error:", error)
      toast({
        title: "Ошибка",
        description: "Не удалось скачать документ",
        variant: "destructive",
      })
    }
  }

  const renderDocumentPreview = (doc: Document) => {
    const mimeType = doc.mimeType?.toLowerCase() || ""
    const url = doc.fileUrl // уже полный URL

    // Изображения
    if (mimeType.startsWith("image/")) {
      return (
        <div className="flex flex-col items-center">
          <img
            src={url}
            alt={doc.title}
            className="max-w-full h-auto object-contain rounded"
            style={{ maxHeight: "70vh" }}
            onError={() =>
              toast({
                title: "Ошибка",
                description: "Не удалось загрузить изображение",
                variant: "destructive",
              })
            }
          />
          <Button onClick={() => handleDownloadDocument(doc)} className="mt-6" variant="outline">
            <Download className="mr-2 h-4 w-4" />
            Скачать изображение
          </Button>
        </div>
      )
    }

    // PDF
    if (mimeType === "application/pdf") {
      return (
        <div className="flex flex-col items-center">
          <iframe
            src={`${url}#toolbar=0&navpanes=0&scrollbar=1`}
            className="w-full border-0 rounded"
            style={{ height: "70vh" }}
            title={doc.title}
          />
          <Button onClick={() => handleDownloadDocument(doc)} className="mt-6" variant="outline">
            <Download className="mr-2 h-4 w-4" />
            Скачать PDF
          </Button>
        </div>
      )
    }

    // Остальные файлы
    return (
      <div className="text-center p-12">
        <FileText className="w-20 h-20 mx-auto text-gray-400" />
        <p className="mt-6 text-xl font-medium">{doc.title}</p>
        <p className="text-muted-foreground mt-2">Тип: {mimeType || "неизвестный"}</p>
        <p className="text-muted-foreground">
          Размер: {doc.fileSize ? `${(doc.fileSize / 1024).toFixed(1)} KB` : "Неизвестно"}
        </p>
        <Button onClick={() => handleDownloadDocument(doc)} className="mt-8" variant="outline">
          <Download className="mr-2 h-4 w-4" />
          Скачать документ
        </Button>
      </div>
    )
  }

  return (
    <Card>
      <CardContent className="pt-6">
        <div className="flex justify-end mb-6">
          <Dialog open={isAddDocumentOpen} onOpenChange={setIsAddDocumentOpen}>
            <DialogTrigger asChild>
              <Button>
                <FileUp className="mr-2 h-4 w-4" />
                Добавить документ
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Добавить документ</DialogTitle>
                <DialogDescription>Загрузите новый документ для семьи</DialogDescription>
              </DialogHeader>
              <form onSubmit={handleAddDocument}>
                <div className="grid gap-4 py-4">
                  <div className="grid gap-2">
                    <Label htmlFor="title">Название документа</Label>
                    <Input id="title" name="title" required />
                  </div>

                  <div className="grid gap-2">
                    <Label htmlFor="type">Тип документа</Label>
                    <Select name="type">
                      <SelectTrigger id="type">
                        <SelectValue placeholder="Выберите тип" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="act">Акт</SelectItem>
                        <SelectItem value="certificate">Справка</SelectItem>
                        <SelectItem value="application">Заявление</SelectItem>
                        <SelectItem value="document">Документ</SelectItem>
                        <SelectItem value="other">Другое</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="grid gap-2">
                    <Label>Дата документа</Label>
                    <DatePicker
                      value={selectedDate}
                      onChange={(value) => {
                        const dateStr = value instanceof Date
                          ? value.toISOString().split("T")[0]
                          : typeof value === "string" && value
                          ? value
                          : ""
                        setSelectedDate(dateStr)
                      }}
                    />
                  </div>

                  <div className="grid gap-2">
                    <Label htmlFor="file">Файл</Label>
                    <Input id="file" name="file" type="file" required />
                  </div>
                </div>
                <DialogFooter>
                  <Button type="submit">Добавить</Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
        </div>

        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Название документа</TableHead>
              <TableHead>Тип</TableHead>
              <TableHead>Дата</TableHead>
              <TableHead>Автор</TableHead>
              <TableHead>Действия</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {documents.map((document) => (
              <TableRow key={document.id}>
                <TableCell className="font-medium">{document.title}</TableCell>
                <TableCell>{document.type}</TableCell>
                <TableCell>{new Date(document.uploadDate).toLocaleDateString("ru-RU")}</TableCell>
                <TableCell>{document.uploadedBy.fullName}</TableCell>
                <TableCell>
                  <div className="flex space-x-1">
                    <Button variant="ghost" size="icon" onClick={() => handleViewDocument(document)}>
                      <Eye className="h-4 w-4" />
                    </Button>
                    <Button variant="ghost" size="icon" onClick={() => handleDownloadDocument(document)}>
                      <Download className="h-4 w-4" />
                    </Button>
                    <Button variant="ghost" size="icon" onClick={() => handleDeleteDocument(document.id)}>
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>

        {/* Модальное окно просмотра документа */}
        <Dialog open={isViewDocumentOpen} onOpenChange={setIsViewDocumentOpen}>
          <DialogContent className="max-w-5xl max-h-[90vh]">
            <DialogHeader>
              <DialogTitle>{selectedDocument?.title}</DialogTitle>
              <DialogDescription>
                {selectedDocument?.type} •{" "}
                {selectedDocument?.uploadDate
                  ? new Date(selectedDocument.uploadDate).toLocaleDateString("ru-RU")
                  : ""}
              </DialogDescription>
            </DialogHeader>

            <div className="py-4 overflow-auto max-h-[70vh]">
              {selectedDocument ? renderDocumentPreview(selectedDocument) : <p>Документ не выбран</p>}
            </div>

            <DialogFooter className="flex justify-between">
              <Button
                variant="outline"
                onClick={() => selectedDocument && handleDownloadDocument(selectedDocument)}
              >
                <Download className="mr-2 h-4 w-4" />
                Скачать
              </Button>
              <Button onClick={() => setIsViewDocumentOpen(false)}>Закрыть</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </CardContent>
    </Card>
  )
}