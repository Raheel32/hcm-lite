from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.core.deps import require_roles
from app.database import get_db
from app.models.user import Role, User
from app.schemas.insights import InsightsOut
from app.services import insights_service, settings_service
from app.services import metrics_service as metrics

router = APIRouter(prefix="/insights", tags=["Absence warnings and attrition risk"])


@router.get("", response_model=InsightsOut)
def read_insights(
    department_id: int | None = None,
    user: User = Depends(require_roles(Role.admin, Role.hr)),
    db: Session = Depends(get_db),
):
    try:
        return insights_service.insights(db, department_id)
    except metrics.NotFound:
        raise HTTPException(status_code=404, detail="Department not found")
    except settings_service.NotInitialized:
        raise HTTPException(status_code=409, detail="Complete first-run setup first")
