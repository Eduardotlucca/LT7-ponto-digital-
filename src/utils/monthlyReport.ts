import {
  computeMonthlyWorkdayReport,
  formatMinutesAsHoursPT,
  getCurrentLisbonMonthInputValue,
  monthInputToPeriodLabel,
  normalizePeriodToMMYYYY,
  type DayWorkSegment,
  type EmployeeWorkplaceBreakdown,
  type EntryIntegrityResult,
  type MonthlyDailyBreakdown,
  type MonthlyEmployeeSummary,
  type MonthlyReportData,
  type MonthlyWorkplaceSummary,
  type WorkdayCompensationRateInput,
  type WorkdayValidationSummary,
} from '../../shared/workdayEngine';
import {
  CompanyRecord,
  CompensationRateRecord,
  EmployeeRecord,
  ScheduleRecord,
  TimeEntryRecord,
  WorkplaceRecord,
} from '../types/domain';

export type {
  DayWorkSegment,
  EmployeeWorkplaceBreakdown,
  EntryIntegrityResult,
  MonthlyDailyBreakdown,
  MonthlyEmployeeSummary,
  MonthlyReportData,
  MonthlyWorkplaceSummary,
  WorkdayCompensationRateInput,
  WorkdayValidationSummary,
};

export {
  formatMinutesAsHoursPT,
  getCurrentLisbonMonthInputValue,
  monthInputToPeriodLabel,
  normalizePeriodToMMYYYY,
};

export function buildMonthlyReportData(params: {
  company: CompanyRecord;
  periodLabel: string;
  entries: TimeEntryRecord[];
  employees: EmployeeRecord[];
  schedules: ScheduleRecord[];
  workplaces: WorkplaceRecord[];
  compensationRates?: CompensationRateRecord[];
  filterEmployeeUid?: string | null;
  filterWorkplaceId?: string | null;
}): MonthlyReportData {
  return computeMonthlyWorkdayReport({
    company: params.company,
    periodLabel: params.periodLabel,
    entries: params.entries,
    employees: params.employees,
    schedules: params.schedules,
    workplaces: params.workplaces,
    compensationRates: params.compensationRates ?? [],
    filterEmployeeUid: params.filterEmployeeUid ?? null,
    filterWorkplaceId: params.filterWorkplaceId ?? null,
    validatedByServer: false,
  });
}
