"""Password rules and password hashing, in one place.

Rules (kept deliberately simple, as recommended by NIST SP 800-63B):
  - 12 to 128 characters, spaces and any characters allowed (long passphrases are welcome)
  - no arbitrary "must contain a digit and a symbol" rules
  - reject passwords that are trivially guessable: common passwords, a common word with digits
    on the end, keyboard or number runs, very few different characters, or the person's own
    email name / company name

Hashing: bcrypt only looks at the first 72 BYTES of a password, and newer bcrypt versions raise an
error beyond that. New hashes therefore run the password through SHA-256 first, so every
character counts and nothing can crash. Old-style hashes keep working and are upgraded at the next login.
"""
import base64
import hashlib
import re
import secrets

import bcrypt

MIN_LENGTH = 12
MAX_LENGTH = 128
NEW_PREFIX = "bcrypt-sha256$"


class PasswordPolicyError(Exception):
    def __init__(self, message: str):
        super().__init__(message)
        self.message = message


# ---------- the policy ----------

# Common words people build passwords from. A password that is one of these plus digits or
# symbols (Welcome2026!!, P@ssw0rd1234) is rejected. Longer passphrases are not affected.
_COMMON_WORDS = {
    "password", "passwd", "admin", "administrator", "letmein", "welcome", "qwerty", "qwertyuiop",
    "asdfgh", "asdfghjkl", "zxcvbn", "zxcvbnm", "qazwsx", "qazwsxedc", "iloveyou", "loveyou",
    "monkey", "dragon", "master", "sunshine", "princess", "football", "baseball", "basketball",
    "superman", "batman", "trustno", "shadow", "michael", "jennifer", "charlie", "jordan", "hunter",
    "freedom", "whatever", "starwars", "login", "abcdef", "abcdefgh", "secret", "changeme", "default",
    "guest", "root", "user", "testing", "hello", "helloworld", "computer", "internet", "google",
    "facebook", "whatsapp", "samsung", "iphone", "apple", "orange", "banana", "purple", "yellow",
    "silver", "golden", "diamond", "ranger", "pepper", "ginger", "cookie", "chocolate", "flower",
    "butterfly", "rainbow", "angel", "bailey", "tigger", "cheese", "killer", "soccer", "cricket",
    "summer", "winter", "spring", "autumn", "january", "february", "march", "april", "june", "july",
    "august", "september", "october", "november", "december", "monday", "tuesday", "wednesday",
    "thursday", "friday", "saturday", "sunday", "pakistan", "karachi", "lahore", "islamabad",
    "muhammad", "mohammad", "ahmed", "ayesha", "fatima", "bismillah", "allah", "hcmlite", "hcm",
    "company", "employee", "payroll", "salary", "money", "saylani", "newpassword", "mypassword",
}
# Whole passwords (letters and digits only) that are common even though they are long enough
_COMMON_WHOLE = {
    "1q2w3e4r5t6y", "1qaz2wsx3edc", "1qaz2wsx3edc4rfv", "q1w2e3r4t5y6", "qwerty123456", "qwertyuiop123",
    "zaq12wsxcde3", "abc123abc123", "123123123123", "123456123456", "123456abcdef", "abcdef123456",
}
# Runs of consecutive digits, letters or keyboard keys (forwards and backwards)
_RUNS = []
for _run in ("01234567890123456789", "abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyz",
             "qwertyuiopasdfghjklzxcvbnm", "1234567890qwertyuiop"):
    _RUNS += [_run, _run[::-1]]

_LEET = str.maketrans({"@": "a", "4": "a", "0": "o", "1": "i", "3": "e", "5": "s", "7": "t", "$": "s"})


def _forms(text: str) -> set[str]:
    """Letters-only versions of a text, for comparing against common words. Two versions, because digits mean
    two different things: padding around a word (Welcome2026!!!) or a letter in disguise (p@ssw0rd).
      1. every non-letter simply removed:               pass123word -> password, Welcome2026!!! -> welcome
      2. padding trimmed first, then look-alikes turned back into letters:   p@ssw0rd1234! -> password
    """
    lowered = text.lower()
    plain = re.sub(r"[^a-z]", "", lowered)
    core = re.sub(r"^[\d\W_]+|[\d\W_]+$", "", lowered)  # trim digits and symbols from both ends
    disguised = re.sub(r"[^a-z]", "", core.translate(_LEET))
    return {form for form in (plain, disguised) if form}


def _context_terms(context: list[str] | None) -> set[str]:
    terms = set()
    for item in context or []:
        for part in re.split(r"[@\s]+", item):
            terms |= {form for form in _forms(part) if len(form) >= 4}
    return terms


def validate_password(password: str, context: list[str] | None = None) -> None:
    """Raise PasswordPolicyError with a friendly message, or return quietly if the password is acceptable.

    context: words the password must not contain, such as the person's email and the company name.
    """
    if len(password) < MIN_LENGTH:
        raise PasswordPolicyError(f"The password must be at least {MIN_LENGTH} characters long.")
    if len(password) > MAX_LENGTH:
        raise PasswordPolicyError(f"The password can be at most {MAX_LENGTH} characters long.")

    too_easy = "This password is too easy to guess. Use a longer passphrase or something less predictable."
    forms = _forms(password)
    alnum = re.sub(r"[^a-z0-9]", "", password.lower())

    if len(set(password)) < 5:
        raise PasswordPolicyError(too_easy)
    if alnum in _COMMON_WHOLE or (len(alnum) >= 8 and any(alnum in run for run in _RUNS)):
        raise PasswordPolicyError(too_easy)
    for form in forms:
        for word in _COMMON_WORDS:
            if len(form) % len(word) == 0 and word * (len(form) // len(word)) == form:
                raise PasswordPolicyError(too_easy)  # a common word, or that word repeated, plus padding
    terms = _context_terms(context)
    if any(term in form for term in terms for form in forms):
        raise PasswordPolicyError("The password must not contain your email name or the company name.")


# ---------- hashing ----------

def _prehash(password: str) -> bytes:
    return base64.b64encode(hashlib.sha256(password.encode("utf-8")).digest())  # 44 bytes, always under bcrypt's limit


def hash_password(password: str, rounds: int = 12) -> str:
    """Turn a plain password into a one-way hash for the database.
    Slow on purpose, against guessing. Only long random passwords may use fewer rounds: those cannot be guessed anyway."""
    hashed = bcrypt.hashpw(_prehash(password), bcrypt.gensalt(rounds))
    return NEW_PREFIX + hashed.decode("ascii")


def verify_password(password: str, password_hash: str) -> bool:
    """Check a password against a stored hash. Never raises: anything unusable simply does not match."""
    try:
        if password_hash.startswith(NEW_PREFIX):
            return bcrypt.checkpw(_prehash(password), password_hash[len(NEW_PREFIX):].encode("ascii"))
        raw = password.encode("utf-8")
        if len(raw) > 72:
            return False  # an old-style hash could never have been made from a password this long
        return bcrypt.checkpw(raw, password_hash.encode("utf-8"))
    except (ValueError, TypeError, UnicodeError):
        return False


def needs_rehash(password_hash: str) -> bool:
    """True for old-style hashes, which are upgraded the next time the person signs in."""
    return not password_hash.startswith(NEW_PREFIX)


_dummy_hash: str | None = None


def dummy_verify(password: str) -> None:
    """Do the same amount of work as a real password check, for emails that do not exist.
    Without this, unknown emails answer much faster and attackers could list which emails are real."""
    global _dummy_hash
    if _dummy_hash is None:
        _dummy_hash = hash_password(secrets.token_hex(16))
    verify_password(password, _dummy_hash)
