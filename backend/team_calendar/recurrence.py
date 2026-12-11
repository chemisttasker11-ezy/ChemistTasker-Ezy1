"""Bounded expansion anchored to the original calendar series, not the view window."""
from calendar import monthrange
from datetime import date, timedelta


def expand_recurrence_dates(start_date, recurrence, from_date, to_date):
    if not recurrence or not isinstance(recurrence, dict) or to_date < from_date:
        return []
    try:
        interval = int(recurrence.get('interval') or 1)
        if interval < 1:
            return []
        until = date.fromisoformat(recurrence['until_date']) if recurrence.get('until_date') else to_date
        limit = min(to_date, until)
        if limit < max(start_date, from_date):
            return []
        frequency = str(recurrence.get('freq', '')).upper()
        result = []
        if frequency == 'DAILY':
            steps = max(0, ((from_date - start_date).days + interval - 1) // interval)
            current = start_date + timedelta(days=steps * interval)
            while current <= limit:
                result.append(current)
                if (limit - current).days < interval:
                    break
                current += timedelta(days=interval)
        elif frequency == 'WEEKLY':
            weekdays = recurrence.get('byweekday') or [start_date.weekday()]
            weekdays = sorted({int(day) for day in weekdays if type(day) is int and 0 <= day <= 6})
            anchor = start_date - timedelta(days=start_date.weekday())
            first_week = max(0, (from_date - anchor).days // 7)
            current = anchor + timedelta(weeks=(first_week // interval) * interval)
            while current <= limit:
                for weekday in weekdays:
                    occurrence = current + timedelta(days=weekday)
                    if max(start_date, from_date) <= occurrence <= limit:
                        result.append(occurrence)
                if (limit - current).days < 7 * interval:
                    break
                current += timedelta(weeks=interval)
        elif frequency == 'MONTHLY':
            difference = (from_date.year - start_date.year) * 12 + from_date.month - start_date.month
            step = max(0, difference // interval)
            while True:
                month_index = start_date.year * 12 + start_date.month - 1 + step * interval
                year, month = divmod(month_index, 12)
                month += 1
                occurrence = date(year, month, min(start_date.day, monthrange(year, month)[1]))
                if occurrence > limit:
                    break
                if occurrence >= max(start_date, from_date):
                    result.append(occurrence)
                step += 1
        excluded = set(recurrence.get("excluded_dates") or [])
        return [day for day in result if day.isoformat() not in excluded]
    except (TypeError, ValueError, OverflowError):
        return []
