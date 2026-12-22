import time

from google.genai import errors

_RETRYABLE_CODES = (429, 503)


def generate_with_fallback(generate, primary_model: str, fallback_model: str, max_attempts_per_model: int = 3):
    """Call generate(model) against primary_model, retrying with exponential
    backoff on 429/503. If every attempt against primary_model exhausts with
    a retryable error, retry the same way against fallback_model before
    giving up. Any non-retryable error is raised immediately without
    falling back - a different model won't fix a bad request.
    """
    last_error: errors.APIError | None = None

    for model in (primary_model, fallback_model):
        for attempt in range(1, max_attempts_per_model + 1):
            try:
                return generate(model)
            except errors.APIError as e:
                if e.code not in _RETRYABLE_CODES:
                    raise

                last_error = e

                if attempt < max_attempts_per_model:
                    time.sleep(2 ** (attempt - 1))

    raise last_error
