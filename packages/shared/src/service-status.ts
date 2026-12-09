import { z } from 'zod';
export const SERVICE_COMPONENTS = ['all', 'api', 'speech', 'ai'] as const;
export const INCIDENT_SEVERITIES = ['degraded', 'maintenance', 'outage'] as const;
export const INCIDENT_STATES = ['investigating', 'monitoring', 'resolved'] as const;
export const IncidentBody = z.object({
  title: z.string().trim().min(1).max(120), message: z.string().trim().min(1).max(2000),
  component: z.enum(SERVICE_COMPONENTS), severity: z.enum(INCIDENT_SEVERITIES), status: z.enum(INCIDENT_STATES),
}).strict();
export const Incident = IncidentBody.extend({ id: z.string().uuid(), createdAt: z.string(), updatedAt: z.string() });
export const IncidentCreateBody = IncidentBody.extend({ requestId: z.string().uuid() });
export type ServiceIncident = z.infer<typeof Incident>;
export const ServiceStatus = z.object({
  checkedAt: z.string(),
  services: z.array(z.object({ id: z.enum(['api', 'speech', 'ai']), state: z.enum(['operational', 'degraded', 'maintenance', 'outage', 'unknown']) })),
  incidents: z.array(Incident),
});
export type PublicServiceStatus = z.infer<typeof ServiceStatus>;
