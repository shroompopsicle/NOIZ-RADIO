FROM python:3.11-slim
WORKDIR /app
RUN pip install --no-cache-dir faster-whisper==1.1.1
COPY aligner.py .
ENV PYTHONUNBUFFERED=1
CMD ["python","aligner.py"]
