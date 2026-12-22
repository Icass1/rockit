// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";
import { RequestLogCodeDistributionSchema } from "./requestLogCodeDistribution";
import { RequestLogDailyStatsSchema } from "./requestLogDailyStats";
import { RequestLogHourlyStatsSchema } from "./requestLogHourlyStats";
import { RequestLogLatencyPercentilesSchema } from "./requestLogLatencyPercentiles";
import { RequestLogMethodDistributionSchema } from "./requestLogMethodDistribution";
import { RequestLogRouteStatsSchema } from "./requestLogRouteStats";
import { RequestLogTimeSeriesPointSchema } from "./requestLogTimeSeriesPoint";
import { RequestLogTopIpSchema } from "./requestLogTopIp";
import { RequestLogUserActivitySchema } from "./requestLogUserActivity";

export const RequestLogStatsResponseSchema = z.lazy(() =>
    z.object({
        totalRequests: z.number(),
        timeSeries: z.array(z.lazy(() => RequestLogTimeSeriesPointSchema)),
        routeStats: z.array(z.lazy(() => RequestLogRouteStatsSchema)),
        topIps: z.array(z.lazy(() => RequestLogTopIpSchema)),
        codeDistribution: z.array(
            z.lazy(() => RequestLogCodeDistributionSchema)
        ),
        methodDistribution: z.array(
            z.lazy(() => RequestLogMethodDistributionSchema)
        ),
        userActivity: z.array(z.lazy(() => RequestLogUserActivitySchema)),
        hourlyStats: z.array(z.lazy(() => RequestLogHourlyStatsSchema)),
        dailyStats: z.array(z.lazy(() => RequestLogDailyStatsSchema)),
        latencyPercentiles: z.lazy(() => RequestLogLatencyPercentilesSchema),
        averageTimeMs: z.number(),
        averageRequestsPerDay: z.number(),
    })
);

export type RequestLogStatsResponse = z.infer<
    typeof RequestLogStatsResponseSchema
>;
