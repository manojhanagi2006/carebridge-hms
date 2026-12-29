from sqlalchemy import create_engine, event, make_url
from sqlalchemy.orm import declarative_base, sessionmaker
from app.config import get_settings

settings = get_settings()

database_url = make_url(settings.database_url)
if database_url.drivername in {"postgres", "postgresql", "postgresql+psycopg"}:
    # requirements.txt includes psycopg2-binary, not psycopg v3.
    database_url = database_url.set(drivername="postgresql+psycopg2")

is_sqlite = database_url.drivername.startswith("sqlite")
connect_args = {"check_same_thread": False} if is_sqlite else {"connect_timeout": 8}
engine = create_engine(
    database_url,
    connect_args=connect_args,
    pool_pre_ping=True,
    future=True,
)

if database_url.drivername.startswith("sqlite"):
    @event.listens_for(engine, "connect")
    def _set_sqlite_pragma(dbapi_connection, _connection_record):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine, future=True)
Base = declarative_base()


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
