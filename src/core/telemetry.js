'use strict';

const { NodeSDK } = require('@opentelemetry/sdk-node');
const { getNodeAutoInstrumentations } = require('@opentelemetry/auto-instrumentations-node');
const { PrometheusExporter } = require('@opentelemetry/exporter-prometheus');
const { Resource } = require('@opentelemetry/resources');
const { SemanticResourceAttributes } = require('@opentelemetry/semantic-conventions');
const { trace, context, propagation, SpanStatusCode } = require('@opentelemetry/api');

let sdk = null;
let prometheusExporter = null;

function initTelemetry(serviceName = 'sc-systems-bot') {
  if (sdk) return sdk;

  prometheusExporter = new PrometheusExporter({ port: 9464, endpoint: '/metrics' }, () =>
    console.log('Prometheus scrape endpoint: http://localhost:9464/metrics')
  );
  prometheusExporter.start();

  sdk = new NodeSDK({
    resource: new Resource({
      [SemanticResourceAttributes.SERVICE_NAME]: serviceName,
      [SemanticResourceAttributes.SERVICE_VERSION]: process.env.npm_package_version || '1.0.0',
      [SemanticResourceAttributes.DEPLOYMENT_ENVIRONMENT]: process.env.NODE_ENV || 'development',
    }),
    instrumentations: [
      getNodeAutoInstrumentations({
        '@opentelemetry/instrumentation-http': {
          enabled: true,
          ignoreIncomingPaths: ['/healthz', '/metrics'],
        },
        '@opentelemetry/instrumentation-express': { enabled: true },
        '@opentelemetry/instrumentation-dns': { enabled: true },
        '@opentelemetry/instrumentation-fs': { enabled: true },
      }),
    ],
    serviceName,
  });

  sdk.start();
  console.log('OpenTelemetry initialized');

  process.on('SIGTERM', () => {
    sdk.shutdown().catch(console.error);
  });

  return sdk;
}

function getTracer(name = 'sc-systems-bot') {
  return trace.getTracer(name);
}

function createSpan(name, attributes = {}) {
  const tracer = getTracer();
  return tracer.startActiveSpan(name, { attributes }, span => span);
}

function withSpan(name, fn, attributes = {}) {
  const tracer = getTracer();
  return tracer.startActiveSpan(name, { attributes }, async span => {
    try {
      const result = await fn(span);
      span.setStatus({ code: SpanStatusCode.OK });
      return result;
    } catch (error) {
      span.setStatus({ code: SpanStatusCode.ERROR, message: error.message });
      span.recordException(error);
      throw error;
    } finally {
      span.end();
    }
  });
}

function injectContext(carrier = {}) {
  propagation.inject(context.active(), carrier);
  return carrier;
}

function extractContext(carrier) {
  return propagation.extract(context.active(), carrier);
}

function setSpanAttribute(key, value) {
  const span = trace.getSpan(context.active());
  if (span) span.setAttribute(key, value);
}

function addSpanEvent(name, attributes = {}) {
  const span = trace.getSpan(context.active());
  if (span) span.addEvent(name, attributes);
}

function recordError(error) {
  const span = trace.getSpan(context.active());
  if (span) {
    span.recordException(error);
    span.setStatus({ code: SpanStatusCode.ERROR, message: error.message });
  }
}

module.exports = {
  initTelemetry,
  getTracer,
  createSpan,
  withSpan,
  injectContext,
  extractContext,
  setSpanAttribute,
  addSpanEvent,
  recordError,
  trace,
  context,
  propagation,
};
