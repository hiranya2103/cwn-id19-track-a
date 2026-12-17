# nginx โหมดจำลอง (DESIGN §3) · สร้าง hw_api_key.conf จาก AI_API_KEY ตอนเริ่ม
FROM nginx:1.27-alpine
RUN rm -f /etc/nginx/conf.d/default.conf && mkdir -p /var/log/hw
COPY nginx.conf.template /etc/nginx/templates/hw.conf.template
COPY docker-entrypoint.sh /docker-entrypoint.d/05-hw-api-key.sh
RUN sed -i 's/\r$//' /docker-entrypoint.d/05-hw-api-key.sh && chmod +x /docker-entrypoint.d/05-hw-api-key.sh
ENV NGINX_ENVSUBST_FILTER=^STUDENT_TAG$
EXPOSE 8080
