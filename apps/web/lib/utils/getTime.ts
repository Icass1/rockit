export function getTime(seconds: number, showMilliseconds = false): string {
    if (typeof seconds !== "number" || isNaN(seconds)) {
        return "Invalid input";
    }

    let milliseconds = 0;
    if (showMilliseconds) {
        const totalMilliseconds = Math.round(seconds * 1000);
        seconds = Math.floor(totalMilliseconds / 1000);
        milliseconds = totalMilliseconds % 1000;
    } else {
        seconds = Math.round(seconds);
    }

    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const remainingSeconds = seconds % 60;

    const formattedSeconds = String(remainingSeconds).padStart(2, "0");

    let formattedTime: string;
    if (hours > 0) {
        const formattedMinutes = String(minutes).padStart(2, "0");
        formattedTime = `${hours}:${formattedMinutes}:${formattedSeconds}`;
    } else {
        const formattedMinutes = String(minutes);
        formattedTime = `${formattedMinutes}:${formattedSeconds}`;
    }

    return showMilliseconds
        ? `${formattedTime}.${String(milliseconds).padStart(3, "0")}`
        : formattedTime;
}

export function getDate(timeStamp: number | string): string {
    const date = new Date(timeStamp);

    const day = date.getDate();
    const month = date.toLocaleString("default", { month: "long" });
    const year = date.getFullYear();

    // Add suffix for the day
    const daySuffix = getDaySuffix(day);

    return `${day}${daySuffix} of ${month} of ${year}`;
}

export function getYear(date: string): string {
    const dateSplit = date.split("-");

    return dateSplit[0];
}

function getDaySuffix(day: number): "th" | "st" | "nd" | "rd" {
    if (day >= 11 && day <= 13) return "th"; // Special case for 11, 12, 13
    switch (day % 10) {
        case 1:
            return "st";
        case 2:
            return "nd";
        case 3:
            return "rd";
        default:
            return "th";
    }
}

export function getDateYYYYMMDD(date: string | number): string {
    const d = new Date(date);
    const yearNumber = d.getFullYear();
    const monthNumber = d.getMonth() + 1; // Months start at 0!
    const dayNumber = d.getDate();

    let dayString: string = dayNumber.toString();
    let monthString: string = monthNumber.toString();

    if (dayNumber < 10) dayString = "0" + dayNumber;
    if (monthNumber < 10) monthString = "0" + monthNumber;

    return yearNumber + "-" + monthString + "-" + dayString;
}

export function getDateDDMMYYYY(date: string | number | Date): string {
    const d = new Date(date);
    const yearNumber = d.getFullYear();
    const monthNumber = d.getMonth() + 1; // Months start at 0!
    const dayNumber = d.getDate();

    let dayString: string = dayNumber.toString();
    let monthString: string = monthNumber.toString();

    if (dayNumber < 10) dayString = "0" + dayNumber;
    if (monthNumber < 10) monthString = "0" + monthNumber;

    return dayString + "/" + monthString + "/" + yearNumber;
}

export function getMinutes(seconds: number): string {
    seconds = Math.round(seconds);

    if (typeof seconds !== "number" || isNaN(seconds)) {
        return "Invalid input";
    }

    // Calculate minutes and remaining seconds
    const minutes = Math.floor(seconds / 60);

    // Format the result with leading zeros
    const formattedMinutes = String(minutes);

    return `${formattedMinutes}`;
}

export function getDatabaseDate(
    date?: Date | number | undefined | string
): string {
    if (date instanceof Date) {
        const pad = (n: number): string => n.toString().padStart(2, "0");

        return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
    } else if (typeof date === "number" || typeof date === "string") {
        if (Number(date)) {
            return getDatabaseDate(new Date(Number(date)));
        } else {
            return getDatabaseDate(new Date(date));
        }
    } else if (typeof date === "undefined") {
        return getDatabaseDate(new Date());
    } else {
        throw new Error("getDatabaseDate: invalid date input");
    }
}
