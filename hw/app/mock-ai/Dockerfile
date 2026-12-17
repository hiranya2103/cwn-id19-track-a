# mock-ai-0 / mock-ai-1 · FastAPI (DESIGN §6.3) · พอร์ตจาก env PORT
FROM python:3.12-slim
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PORT=8101 STATE_DIR=/state
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY main.py ./
RUN mkdir -p /state
CMD ["sh", "-c", "exec uvicorn main:app --host 0.0.0.0 --port ${PORT}"]
