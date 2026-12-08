from django import template

from apps.documents.services import tag_label as format_tag_label

register = template.Library()


@register.filter(name="tag_label")
def tag_label(value: str) -> str:
    """Humanize snake_case tag keys while leaving free text untouched."""
    return format_tag_label(value)
