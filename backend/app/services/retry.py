import random
import time
from typing import Callable, TypeVar

T = TypeVar("T")


def compute_backoff_delay(
    attempt: int,
    base_delay: float = 0.75,
    max_delay: float = 10.0,
    jitter_ratio: float = 0.35,
    rng: Callable[[], float] = random.random,
) -> float:
    """
    Computes exponential backoff delay with random jitter.
    `attempt` is 0-indexed (0 = first retry, 1 = second retry, etc.).
    """
    exp_delay = min(max_delay, base_delay * (2 ** max(0, attempt)))
    jitter = exp_delay * jitter_ratio * rng()
    return round(min(max_delay, exp_delay + jitter), 4)


def execute_with_retry(
    fn: Callable[[], T],
    max_attempts: int = 3,
    base_delay: float = 0.75,
    max_delay: float = 10.0,
    sleep_fn: Callable[[float], None] = time.sleep,
) -> T:
    """
    Executes `fn` up to `max_attempts` times with exponential backoff and jitter.
    Raises the last exception if all attempts are exhausted.
    """
    last_error: Exception | None = None
    for attempt in range(max_attempts):
        try:
            return fn()
        except Exception as err:
            last_error = err
            if attempt < max_attempts - 1:
                delay = compute_backoff_delay(
                    attempt=attempt,
                    base_delay=base_delay,
                    max_delay=max_delay,
                )
                sleep_fn(delay)
    assert last_error is not None
    raise last_error
