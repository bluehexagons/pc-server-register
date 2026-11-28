"""CSV contracts shared by project checks and local-data imports."""

import csv
import io

REGISTER_FILES = (
    "assets.csv",
    "market-observations.csv",
    "organizations.csv",
    "purchases.csv",
    "use-cases.csv",
    "value-rankings.csv",
)


def read_schema_header(text: str) -> list[str]:
    text = text.removeprefix("\ufeff")
    validate_csv_quotes(text)
    rows = csv.reader(io.StringIO(text, newline=""), strict=True)
    header = next(rows, [])
    if not header or any(not column.strip() for column in header) or len(set(header)) != len(header):
        raise ValueError("Invalid tracked CSV schema header.")
    if next(rows, None) is not None:
        raise ValueError("tracked CSV schema must contain headers only")
    return header


def validate_csv_quotes(text: str) -> None:
    """Reject bare quotes too: csv.reader(strict=True) still accepts those."""
    text = text.removeprefix("\ufeff")
    quoted = False
    after_quote = False
    field_start = True
    index = 0
    while index < len(text):
        character = text[index]
        if quoted:
            if character == '"':
                if index + 1 < len(text) and text[index + 1] == '"':
                    index += 1
                else:
                    quoted = False
                    after_quote = True
        elif after_quote and character not in ",\r\n":
            raise ValueError(f"Unexpected character after closing quote at position {index}")
        elif character == '"':
            if not field_start:
                raise ValueError(f"Unexpected quote in unquoted field at position {index}")
            quoted = True
            field_start = False
        elif character in ",\r\n":
            after_quote = False
            field_start = True
        else:
            field_start = False
        index += 1
    if quoted:
        raise ValueError("CSV ends inside a quoted field")
